// Dev tool: finds one real mainnet transaction per input kind and writes
// tests/fixtures/mainnet.json. Not runtime code; uses the test-only oracle
// groestlcoinjs-lib to read raw transactions.
//
// Discovery walks recent blocks backwards through a public insight explorer (the
// public Electrum server throttles per-block probing of mostly-empty blocks and
// drops the session). Every candidate is then re-fetched from the Electrum server
// (raw tx and the previous transactions) and re-classified from the raw script
// bytes, so the fixture content comes from Electrum and never from the explorer.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Transaction } from 'groestlcoinjs-lib';

const URL = 'wss://electrum1.groestlcoin.org:50004';
const MAX_BLOCKS = 30000;
const INSIGHT = 'https://groestlsight.groestlcoin.org/api';
const MAX_INPUTS = 4; // keep fixtures small
// Starts at 50 ms; doubles (up to 2 s) whenever the server throttles us.
let SPACING_MS = 50;
const KINDS = ['p2pkh', 'p2wpkh', 'p2sh-p2wpkh', 'p2tr'];
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../tests/fixtures/mainnet.json');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (b) => Buffer.from(b).toString('hex');

let okStreak = 0;
class ConnectionLost extends Error {}

let ws;
let nextId = 1;
const pending = new Map();
function failAll(err) {
	for (const p of pending.values()) p.rej(err);
	pending.clear();
}
async function connect() {
	ws = new WebSocket(URL);
	const sock = ws;
	await new Promise((res, rej) => {
		sock.onopen = res;
		sock.onerror = () => rej(new ConnectionLost('websocket error'));
	});
	sock.onmessage = (ev) => {
		const msg = JSON.parse(String(ev.data));
		const p = pending.get(msg.id);
		if (!p) return;
		pending.delete(msg.id);
		if (msg.error) {
			const text = typeof msg.error === 'string' ? msg.error : msg.error.message;
			// Throttling is retryable (the server drops the session next); other errors are real answers.
			p.rej(/excessive resource usage/.test(text) ? new ConnectionLost(text) : new Error(text));
		}
		else p.res(msg.result);
	};
	sock.onclose = () => failAll(new ConnectionLost('websocket closed'));
	sock.onerror = () => failAll(new ConnectionLost('websocket error'));
	await rpc('server.version', ['grs-wallet-fixtures', '1.4']);
}
function rpc(method, params) {
	const id = nextId++;
	return new Promise((res, rej) => {
		if (ws.readyState !== WebSocket.OPEN) return rej(new ConnectionLost('websocket not open'));
		pending.set(id, { res, rej });
		const t = setTimeout(() => {
			if (pending.delete(id)) rej(new ConnectionLost('request timeout'));
		}, 30000);
		const done = () => clearTimeout(t);
		pending.get(id).res = (v) => (done(), res(v));
		pending.get(id).rej = (e) => (done(), rej(e));
		ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
	});
}
/** Paced request; reconnects and retries on connection loss. Server errors are thrown as-is. */
async function paced(method, params) {
	for (let attempt = 0; ; attempt++) {
		await sleep(SPACING_MS);
		try {
			const result = await rpc(method, params);
			// Ease back toward the base spacing once requests keep succeeding.
			if (++okStreak >= 100 && SPACING_MS > 50) (SPACING_MS = Math.max(50, SPACING_MS / 2)), (okStreak = 0);
			return result;
		} catch (e) {
			okStreak = 0;
			if (!(e instanceof ConnectionLost) || attempt >= 40) throw e;
			SPACING_MS = Math.min(SPACING_MS * 2, 2000);
			console.log(`connection lost (${e.message}); reconnecting, spacing now ${SPACING_MS} ms`);
			try { ws.close(); } catch {}
			await sleep(Math.min(30000, 5000 * (attempt + 1)));
			try { await connect(); } catch (e2) { console.log(`reconnect failed: ${e2.message}`); }
		}
	}
}
await connect();

const rawCache = new Map();
async function getRaw(txid) {
	if (!rawCache.has(txid)) {
		if (rawCache.size > 500) rawCache.clear();
		rawCache.set(txid, await paced('blockchain.transaction.get', [txid]));
	}
	return rawCache.get(txid);
}

/** Script type of a prevout script, or null when it is none of the four we want. */
function scriptKind(s) {
	if (s.length === 25 && s[0] === 0x76 && s[1] === 0xa9 && s[2] === 20 && s[23] === 0x88 && s[24] === 0xac) return 'p2pkh';
	if (s.length === 23 && s[0] === 0xa9 && s[1] === 20 && s[22] === 0x87) return 'p2sh';
	if (s.length === 22 && s[0] === 0 && s[1] === 20) return 'p2wpkh';
	if (s.length === 34 && s[0] === 0x51 && s[1] === 32) return 'p2tr';
	return null;
}

/** Kind of spend an input is, given its prevout script; null if it does not qualify. */
function inputKind(input, prevScript) {
	const k = scriptKind(prevScript);
	if (k === 'p2pkh') return 'p2pkh';
	if (k === 'p2wpkh') return 'p2wpkh';
	if (k === 'p2sh') {
		const ss = input.script;
		// scriptSig must be exactly one push of 0014<20 bytes>
		if (ss.length === 23 && ss[0] === 22 && ss[1] === 0 && ss[2] === 20) return 'p2sh-p2wpkh';
		return null;
	}
	if (k === 'p2tr') {
		const w = input.witness;
		if (w.length === 1 && (w[0].length === 64 || w[0].length === 65)) return 'p2tr';
		return null;
	}
	return null;
}

const tip = (await paced('blockchain.headers.subscribe', [])).height;
console.log(`tip ${tip}`);

async function insight(path) {
	for (let attempt = 0; ; attempt++) {
		await sleep(SPACING_MS);
		const res = await fetch(`${INSIGHT}${path}`);
		if (res.ok) return res.json();
		if (attempt >= 5) throw new Error(`insight ${path}: HTTP ${res.status}`);
		await sleep(2000 * (attempt + 1));
	}
}

/** Cheap first-pass guess from explorer data; the real check happens on raw bytes later. */
function guessKind(vin) {
	// The explorer reports no address for native segwit inputs, so use the witness shape.
	const w = vin.txinwitness;
	if (!vin.scriptSig?.hex && w) {
		if (w.length === 2 && w[1].length === 66) return 'p2wpkh';
		if (w.length === 1 && (w[0].length === 128 || w[0].length === 130)) return 'p2tr';
		return null;
	}
	if (!vin.addr) return null;
	if (vin.addr.startsWith('F')) return 'p2pkh';
	if (vin.addr.startsWith('3') && /^160014[0-9a-f]{40}$/.test(vin.scriptSig?.hex ?? '')) return 'p2sh-p2wpkh';
	return null;
}

const found = {};
function save() {
	const txs = {};
	for (const k of KINDS) if (found[k]) txs[k] = found[k];
	mkdirSync(dirname(OUT), { recursive: true });
	writeFileSync(OUT, JSON.stringify({ tip, txs }, null, '\t') + '\n');
}

/** Re-read a candidate from Electrum, classify every input from raw bytes, record what qualifies. */
async function verify(txid, wanted) {
	const raw = await getRaw(txid);
	const tx = Transaction.fromHex(raw);
	if (tx.isCoinbase()) return;
	const prevouts = [];
	const kinds = [];
	for (const input of tx.ins) {
		const prevTxid = Buffer.from(input.hash).reverse().toString('hex');
		const out = Transaction.fromHex(await getRaw(prevTxid)).outs[input.index];
		prevouts.push({ value: String(out.value), script: hex(out.script) });
		kinds.push(inputKind(input, out.script));
	}
	const inputIndex = kinds.indexOf(wanted);
	if (inputIndex < 0) {
		console.log(`candidate ${txid} did not verify as ${wanted}`);
		return;
	}
	found[wanted] = { txid, raw, inputIndex, prevouts };
	save();
	console.log(`FOUND ${wanted} txid ${txid} input ${inputIndex}`);
}

// Most blocks hold only the coinbase, so list whole days at once (txlength is in the listing)
// and open only blocks that carry other transactions.
let lowest = tip + 1; // lowest height covered so far
const day = new Date();
for (let d = 0; d < 400 && tip - lowest + 1 < MAX_BLOCKS && !KINDS.every((k) => found[k]); d++) {
	const date = new Date(day.getTime() - d * 86400000).toISOString().slice(0, 10);
	const { blocks } = await insight(`/blocks?limit=5000&blockDate=${date}`);
	const todo = blocks.filter((b) => b.txlength > 1 && b.height <= tip && tip - b.height < MAX_BLOCKS);
	console.log(`${date}: ${blocks.length} blocks, ${todo.length} with transactions; found: ${Object.keys(found).join(',') || 'none'}`);
	for (const b of todo) {
		if (KINDS.every((k) => found[k])) break;
		for (let page = 0, pages = 1; page < pages; page++) {
			const data = await insight(`/txs/?block=${b.hash}&pageNum=${page}`);
			pages = data.pagesTotal;
			for (const t of data.txs) {
				if (t.vin.length > MAX_INPUTS || t.vin[0].coinbase) continue;
				for (const kind of new Set(t.vin.map(guessKind))) {
					if (kind && !found[kind]) {
						console.log(`candidate ${kind} at height ${b.height}`);
						await verify(t.txid, kind);
					}
				}
			}
		}
	}
	if (blocks.length) lowest = Math.min(lowest, ...blocks.map((b) => b.height));
}
const scanned = tip - lowest + 1;
const height = lowest - 1;
save();
console.log(`\nscanned ${scanned} blocks (heights ${tip} down to ${height + 1})`);
for (const k of KINDS) console.log(`${k}: ${found[k] ? 'found' : 'NOT FOUND'}`);
ws.close();
