import { blockHash, sha256 } from '../grs/hash.js';
import { parseTx, txid as txidOf } from '../grs/tx.js';
import { BackendError, type ChainBackend, type ConnectionStatus } from './types.js';

export { DEFAULT_SERVER } from './types.js';

const REQUEST_TIMEOUT_MS = 15_000;
const PING_INTERVAL_MS = 60_000;
const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
const HEADER_TIME_OFFSET = 68;
const HEADER_LENGTH = 80;
const STABLE_AFTER_MS = 30_000;
const MAX_RELAY_FEE_SAT_VB = 1_000;
const MAX_DETAIL_LENGTH = 200;
/** Largest frame (in characters) that is parsed at all; a hostile server must not be able to stall the device. */
export const MAX_FRAME_CHARS = 4_000_000;
/** Most rows accepted in one list answer (history, unspent). */
export const MAX_ROWS = 10_000;

interface Pending {
	method: string;
	resolve: (v: unknown) => void;
	reject: (e: BackendError) => void;
	timer: ReturnType<typeof setTimeout>;
}

const bad = (detail: string) => new BackendError('backend.badData', detail);

function toHex(b: Uint8Array): string {
	let s = '';
	for (const x of b) s += x.toString(16).padStart(2, '0');
	return s;
}

function fromHex(h: unknown): Uint8Array {
	if (typeof h !== 'string' || h.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(h)) {
		throw bad('invalid hex');
	}
	const out = new Uint8Array(h.length / 2);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
	return out;
}

/** Electrum scripthash: sha256(script), byte-reversed, hex. */
function scriptHash(script: Uint8Array): string {
	return toHex(sha256(script).reverse());
}

/** Server-supplied text is untrusted: keep only its message, without control characters, bounded. */
function safeDetail(e: unknown): string {
	const raw = isObj(e) ? e.message : e;
	const text = typeof raw === 'string' ? raw : 'unknown error';
	// eslint-disable-next-line no-control-regex
	return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, MAX_DETAIL_LENGTH);
}

const isObj = (v: unknown): v is Record<string, unknown> =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const isHeight = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isTxid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-fA-F]{64}$/.test(v);

function asArray(v: unknown): unknown[] {
	if (!Array.isArray(v)) throw bad('expected array');
	if (v.length > MAX_ROWS) throw bad('too many rows');
	return v;
}

export function createElectrumBackend(
	url: string,
	WebSocketCtor: typeof WebSocket = WebSocket
): ChainBackend {
	let sock: WebSocket | null = null;
	let ready = false;
	let closedByUser = false;
	let nextId = 1;
	let backoff = BACKOFF_START_MS;
	let status: ConnectionStatus | null = null;
	let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
	let attemptTimer: ReturnType<typeof setTimeout> | null = null;
	let pingTimer: ReturnType<typeof setInterval> | null = null;
	let stableTimer: ReturnType<typeof setTimeout> | null = null;
	const pending = new Map<number, Pending>();
	const waiters: { resolve: () => void; reject: (e: BackendError) => void }[] = [];
	const blockCbs: ((h: number) => void)[] = [];
	const statusCbs: ((s: ConnectionStatus) => void)[] = [];

	function setStatus(s: ConnectionStatus) {
		if (s === status) return;
		status = s;
		for (const cb of [...statusCbs]) {
			try {
				cb(s);
			} catch {
				// a faulty listener must not tear down the connection
			}
		}
	}

	function emitBlock(height: number) {
		for (const cb of [...blockCbs]) {
			try {
				cb(height);
			} catch {
				// a faulty listener must not tear down the connection
			}
		}
	}

	function failAll(err: () => BackendError) {
		for (const [id, p] of pending) {
			clearTimeout(p.timer);
			pending.delete(id);
			p.reject(err());
		}
	}

	/** Send a request on a specific socket, whether or not the handshake finished. */
	function send(s: WebSocket, method: string, params: unknown[]): Promise<unknown> {
		return new Promise((resolve, reject) => {
			const id = nextId++;
			const timer = setTimeout(() => {
				pending.delete(id);
				reject(new BackendError('backend.timeout', method));
			}, REQUEST_TIMEOUT_MS);
			pending.set(id, { method, resolve, reject, timer });
			try {
				s.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
			} catch {
				clearTimeout(timer);
				pending.delete(id);
				reject(new BackendError('backend.offline'));
			}
		});
	}

	function request(method: string, params: unknown[]): Promise<unknown> {
		if (!ready || !sock) return Promise.reject(new BackendError('backend.offline'));
		return send(sock, method, params);
	}

	function handleFrame(s: WebSocket, data: unknown) {
		if (s !== sock || typeof data !== 'string') return;
		if (data.length > MAX_FRAME_CHARS) {
			// Never parsed. If the request it answers can be identified cheaply, fail that request now.
			const id = /"id"\s*:\s*(\d{1,15})\b/.exec(data.slice(0, 200) + data.slice(-200))?.[1];
			const p = id === undefined ? undefined : pending.get(Number(id));
			if (p) {
				clearTimeout(p.timer);
				pending.delete(Number(id));
				p.reject(bad('response too large'));
			}
			return;
		}
		let msg: unknown;
		try {
			msg = JSON.parse(data);
		} catch {
			return;
		}
		if (!isObj(msg)) return;
		if (typeof msg.id === 'number') {
			const p = pending.get(msg.id);
			if (!p) return;
			clearTimeout(p.timer);
			pending.delete(msg.id);
			if (msg.error !== undefined && msg.error !== null) {
				p.reject(
					new BackendError(
						p.method === 'blockchain.transaction.broadcast' ? 'backend.rejected' : 'backend.badData',
						safeDetail(msg.error)
					)
				);
			} else {
				p.resolve(msg.result);
			}
			return;
		}
		if (msg.method === 'blockchain.headers.subscribe' && Array.isArray(msg.params)) {
			const head = msg.params[0];
			if (isObj(head) && isHeight(head.height)) emitBlock(head.height);
		}
	}

	async function handshake(s: WebSocket) {
		await send(s, 'server.version', ['grs-wallet', '1.4']);
		const head = await send(s, 'blockchain.headers.subscribe', []);
		if (!isObj(head) || !isHeight(head.height)) throw bad('headers.subscribe');
		if (s !== sock) return;
		if (attemptTimer) clearTimeout(attemptTimer);
		attemptTimer = null;
		ready = true;
		// Only a connection that stays up resets the backoff; a server that accepts and then
		// kicks a throttled client must keep seeing growing delays.
		stableTimer = setTimeout(() => {
			stableTimer = null;
			backoff = BACKOFF_START_MS;
		}, STABLE_AFTER_MS);
		setStatus('connected');
		pingTimer = setInterval(() => {
			request('server.ping', []).catch(() => abandon(s));
		}, PING_INTERVAL_MS);
		for (const w of waiters.splice(0)) w.resolve();
		emitBlock(head.height);
	}

	function handleClose(s: WebSocket) {
		if (s !== sock) return;
		sock = null;
		ready = false;
		if (attemptTimer) clearTimeout(attemptTimer);
		attemptTimer = null;
		if (pingTimer) clearInterval(pingTimer);
		pingTimer = null;
		if (stableTimer) clearTimeout(stableTimer);
		stableTimer = null;
		failAll(() => new BackendError('backend.offline'));
		setStatus('offline');
		for (const w of waiters.splice(0)) w.reject(new BackendError('backend.offline'));
		scheduleReconnect();
	}

	/** Drop a socket now, without waiting for a close event a half-open socket may never send. */
	function abandon(s: WebSocket) {
		handleClose(s);
		s.onclose = null;
		try {
			s.close();
		} catch {
			// already gone
		}
	}

	function scheduleReconnect() {
		if (closedByUser) return;
		const delay = backoff;
		backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
		reconnectTimer = setTimeout(() => {
			reconnectTimer = null;
			open();
		}, delay);
	}

	function open() {
		if (sock) return;
		setStatus('connecting');
		let s: WebSocket;
		try {
			s = new WebSocketCtor(url);
		} catch {
			// A constructor failure counts as an immediate close, so the backoff applies.
			setStatus('offline');
			for (const w of waiters.splice(0)) w.reject(new BackendError('backend.offline'));
			scheduleReconnect();
			return;
		}
		sock = s;
		// A connection that has not finished the handshake in time is abandoned.
		attemptTimer = setTimeout(() => abandon(s), REQUEST_TIMEOUT_MS);
		s.onopen = () => {
			handshake(s).catch(() => abandon(s));
		};
		s.onmessage = (e) => handleFrame(s, e.data);
		s.onclose = () => handleClose(s);
		s.onerror = () => {};
	}

	async function history(script: Uint8Array) {
		const rows = asArray(await request('blockchain.scripthash.get_history', [scriptHash(script)]));
		return rows.map((r) => {
			if (!isObj(r) || !isTxid(r.tx_hash) || !isHeight(r.height)) throw bad('get_history');
			return { txid: r.tx_hash.toLowerCase(), height: r.height };
		});
	}

	return {
		connect() {
			closedByUser = false;
			if (ready) return Promise.resolve();
			return new Promise<void>((resolve, reject) => {
				waiters.push({ resolve, reject });
				if (!sock && !reconnectTimer) open();
			});
		},

		close() {
			closedByUser = true;
			if (reconnectTimer) clearTimeout(reconnectTimer);
			reconnectTimer = null;
			const s = sock;
			if (s) {
				abandon(s);
			} else {
				failAll(() => new BackendError('backend.offline'));
				for (const w of waiters.splice(0)) w.reject(new BackendError('backend.offline'));
				setStatus('offline');
			}
		},

		getHistory: history,

		async listUnspent(script) {
			const rows = asArray(await request('blockchain.scripthash.listunspent', [scriptHash(script)]));
			return rows.map((r) => {
				if (
					!isObj(r) ||
					!isTxid(r.tx_hash) ||
					!Number.isSafeInteger(r.tx_pos) ||
					(r.tx_pos as number) < 0 ||
					!isHeight(r.height) ||
					!Number.isSafeInteger(r.value) ||
					(r.value as number) < 0
				) {
					throw bad('listunspent');
				}
				return {
					txid: r.tx_hash.toLowerCase(),
					vout: r.tx_pos as number,
					value: BigInt(r.value as number),
					height: r.height
				};
			});
		},

		async getTransaction(id) {
			const raw = fromHex(await request('blockchain.transaction.get', [id, false]));
			let got: string;
			try {
				got = txidOf(parseTx(raw));
			} catch {
				throw bad('unparsable transaction');
			}
			if (got !== id.toLowerCase()) throw bad('txid mismatch');
			return raw;
		},

		async getBlockTime(height) {
			const header = fromHex(await request('blockchain.block.header', [height]));
			if (header.length !== HEADER_LENGTH) throw bad('header length');
			return new DataView(header.buffer, header.byteOffset, header.length).getUint32(
				HEADER_TIME_OFFSET,
				true
			);
		},

		async getBlockHash(height) {
			const header = fromHex(await request('blockchain.block.header', [height]));
			if (header.length !== HEADER_LENGTH) throw bad('header length');
			return blockHash(header);
		},

		async broadcast(raw) {
			let local: string;
			try {
				local = txidOf(parseTx(raw));
			} catch {
				throw bad('unparsable transaction');
			}
			const id = await request('blockchain.transaction.broadcast', [toHex(raw)]);
			if (!isTxid(id) || id.toLowerCase() !== local) throw bad('broadcast txid mismatch');
			return local;
		},

		async relayFeeRate() {
			const fee = await request('blockchain.relayfee', []);
			if (typeof fee !== 'number' || !Number.isFinite(fee) || fee < 0) throw bad('relayfee');
			// GRS/kB -> sat/kB (rounded to kill float noise) -> sat/vB, rounded up.
			const rate = Math.max(1, Math.ceil(Math.round(fee * 1e8) / 1000));
			// The result is a fee floor, so a hostile server must not be able to inflate it.
			if (rate > MAX_RELAY_FEE_SAT_VB) throw bad('relayfee too high');
			return rate;
		},

		onNewBlock(cb) {
			blockCbs.push(cb);
		},

		onStatus(cb) {
			statusCbs.push(cb);
		}
	};
}
