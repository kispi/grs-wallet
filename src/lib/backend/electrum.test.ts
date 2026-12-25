import { CHAINS, type Chain } from '../chains.js';
import { createHash } from 'node:crypto';
import { Block } from 'groestlcoinjs-lib';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../grs/hash.js';
import { createElectrumBackend as createElectrumBackendOn, MAX_FRAME_CHARS, MAX_ROWS } from './electrum.js';
import { BackendError, type ChainBackend, type ConnectionStatus } from './types.js';

const GRS = CHAINS.grs;
const createElectrumBackend = (url: string, WebSocketCtor: Parameters<typeof createElectrumBackendOn>[2]) =>
	createElectrumBackendOn(GRS, url, WebSocketCtor);

const fixtures = JSON.parse(
	readFileSync(new URL('../../../tests/fixtures/mainnet.json', import.meta.url), 'utf8')
) as { txs: Record<string, { txid: string; raw: string }> };
// Header of Groestlcoin mainnet block 0 (public chain data).
const GENESIS_HEADER_HEX =
	'700000000000000000000000000000000000000000000000000000000000000000000000bb2866aaca46c4428ad08b57bc9d1493abaf64724b6c3052a7c8f958df68e93ced3d2b53ffff0f1e835b0300';
const fx = fixtures.txs.p2wpkh;
const other = fixtures.txs.p2pkh;

interface Req {
	id: number;
	method: string;
	params: unknown[];
}

class FakeWebSocket {
	static instances: FakeWebSocket[] = [];
	onopen: (() => void) | null = null;
	onmessage: ((e: { data: unknown }) => void) | null = null;
	onclose: (() => void) | null = null;
	onerror: (() => void) | null = null;
	sent: Req[] = [];
	closed = false;
	constructor(public url: string) {
		FakeWebSocket.instances.push(this);
	}
	send(data: string) {
		this.sent.push(JSON.parse(data));
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		this.onclose?.();
	}
	// test-side helpers
	open() {
		this.onopen?.();
	}
	push(frame: unknown) {
		this.onmessage?.({ data: typeof frame === 'string' ? frame : JSON.stringify(frame) });
	}
	drop() {
		this.close();
	}
	last(method: string): Req {
		const r = [...this.sent].reverse().find((q) => q.method === method);
		if (!r) throw new Error(`no ${method} request sent`);
		return r;
	}
	reply(method: string, result: unknown) {
		this.push({ jsonrpc: '2.0', id: this.last(method).id, result });
	}
	fail(method: string, message: string) {
		this.push({ jsonrpc: '2.0', id: this.last(method).id, error: { code: 1, message } });
	}
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const fromHex = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));

const ws = () => FakeWebSocket.instances.at(-1)!;

async function connected(): Promise<{ b: ChainBackend; sock: FakeWebSocket }> {
	const b = createElectrumBackend('wss://example.invalid', FakeWebSocket as never);
	const p = b.connect();
	const sock = ws();
	sock.open();
	await flush();
	sock.reply('server.version', ['ElectrumX 1.15.0', '1.4']);
	await flush();
	sock.reply('blockchain.headers.subscribe', { height: 100, hex: '00' });
	await p;
	return { b, sock };
}

beforeEach(() => {
	vi.useFakeTimers();
	FakeWebSocket.instances = [];
});
afterEach(() => {
	vi.useRealTimers();
});

describe('handshake', () => {
	it('negotiates the protocol, subscribes to headers and reports the tip', async () => {
		const b = createElectrumBackend('wss://example.invalid', FakeWebSocket as never);
		const statuses: ConnectionStatus[] = [];
		const heights: number[] = [];
		b.onStatus((s) => statuses.push(s));
		b.onNewBlock((h) => heights.push(h));
		const p = b.connect();
		const sock = ws();
		expect(sock.url).toBe('wss://example.invalid');
		sock.open();
		await flush();
		expect(sock.last('server.version').params).toEqual(['grs-wallet', '1.4']);
		sock.reply('server.version', ['ElectrumX 1.15.0', '1.4']);
		await flush();
		expect(sock.last('blockchain.headers.subscribe').params).toEqual([]);
		expect(statuses).toEqual(['connecting']);
		sock.reply('blockchain.headers.subscribe', { height: 123, hex: '00' });
		await p;
		expect(statuses).toEqual(['connecting', 'connected']);
		expect(heights).toEqual([123]);
		sock.push({ jsonrpc: '2.0', method: 'blockchain.headers.subscribe', params: [{ height: 124, hex: '00' }] });
		expect(heights).toEqual([123, 124]);
		b.close();
	});

	it('pings every 60 seconds', async () => {
		const { b, sock } = await connected();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(sock.last('server.ping').params).toEqual([]);
		sock.reply('server.ping', null);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(sock.sent.filter((r) => r.method === 'server.ping')).toHaveLength(2);
		b.close();
	});
});

describe('requests', () => {
	it('getHistory sends the reversed sha256 scripthash', async () => {
		const { b, sock } = await connected();
		const script = Uint8Array.from([0x00, 0x14, ...new Uint8Array(20).fill(7)]);
		const p = b.getHistory(script);
		await flush();
		const req = sock.last('blockchain.scripthash.get_history');
		expect(req.params).toEqual([hex(sha256(script).reverse())]);
		sock.reply('blockchain.scripthash.get_history', [
			{ tx_hash: 'aa'.repeat(32), height: 10 },
			{ tx_hash: 'bb'.repeat(32), height: 0, fee: 5 }
		]);
		expect(await p).toEqual([
			{ txid: 'aa'.repeat(32), height: 10 },
			{ txid: 'bb'.repeat(32), height: 0 }
		]);
		b.close();
	});

	it('listUnspent converts value to bigint', async () => {
		const { b, sock } = await connected();
		const p = b.listUnspent(Uint8Array.from([1, 2, 3]));
		await flush();
		expect(sock.last('blockchain.scripthash.listunspent').params).toEqual([
			hex(sha256(Uint8Array.from([1, 2, 3])).reverse())
		]);
		sock.reply('blockchain.scripthash.listunspent', [
			{ tx_hash: 'cc'.repeat(32), tx_pos: 2, height: 55, value: 123456789012 }
		]);
		expect(await p).toEqual([
			{ txid: 'cc'.repeat(32), vout: 2, value: 123456789012n, height: 55 }
		]);
		b.close();
	});

	it('getTransaction returns the raw bytes when the txid matches', async () => {
		const { b, sock } = await connected();
		const p = b.getTransaction(fx.txid);
		await flush();
		expect(sock.last('blockchain.transaction.get').params).toEqual([fx.txid, false]);
		sock.reply('blockchain.transaction.get', fx.raw);
		expect(hex(await p)).toBe(fx.raw);
		b.close();
	});

	it('getTransaction rejects bytes whose txid differs from the request', async () => {
		const { b, sock } = await connected();
		const p = b.getTransaction(fx.txid);
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
		await flush();
		sock.reply('blockchain.transaction.get', other.raw);
		await assertion;
		b.close();
	});

	it.each([
		['odd-length hex', fx.raw.slice(0, -1)],
		['non-hex characters', 'zz' + fx.raw.slice(2)],
		['not a string', 42]
	])('getTransaction rejects %s with backend.badData', async (_n, bad) => {
		const { b, sock } = await connected();
		const p = b.getTransaction(fx.txid);
		const assertion = expect(p).rejects.toBeInstanceOf(BackendError);
		await flush();
		sock.reply('blockchain.transaction.get', bad);
		await assertion;
		await expect(p).rejects.toMatchObject({ code: 'backend.badData' });
		b.close();
	});

	it('getBlockTime reads the uint32 LE at header offset 68', async () => {
		const { b, sock } = await connected();
		const header = new Uint8Array(80);
		new DataView(header.buffer).setUint32(68, 1_700_000_123, true);
		const p = b.getBlockTime(777);
		await flush();
		expect(sock.last('blockchain.block.header').params).toEqual([777]);
		sock.reply('blockchain.block.header', hex(header));
		expect(await p).toBe(1_700_000_123);
		b.close();
	});

	it('getBlockTime rejects a short header', async () => {
		const { b, sock } = await connected();
		const p = b.getBlockTime(1);
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
		await flush();
		sock.reply('blockchain.block.header', '00'.repeat(79));
		await assertion;
		b.close();
	});

	it('getBlockHash hashes the 80-byte header with Groestl and matches groestlcoinjs-lib', async () => {
		const { b, sock } = await connected();
		const p = b.getBlockHash(0);
		await flush();
		expect(sock.last('blockchain.block.header').params).toEqual([0]);
		sock.reply('blockchain.block.header', GENESIS_HEADER_HEX);
		const got = await p;
		expect(got).toBe(Block.fromHex(GENESIS_HEADER_HEX).getId());
		expect(got).toBe('00000ac5927c594d49cc0bdb81759d0da8297eb614683d3acb62f0703b639023');
		b.close();
	});

	it('getBlockHash rejects a header that is not 80 bytes', async () => {
		const { b, sock } = await connected();
		const p = b.getBlockHash(0);
		await flush();
		const a = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
		sock.reply('blockchain.block.header', 'aa'.repeat(79));
		await a;
		b.close();
	});

	it('broadcast sends hex and returns the txid', async () => {
		const { b, sock } = await connected();
		const p = b.broadcast(fromHex(fx.raw));
		await flush();
		expect(sock.last('blockchain.transaction.broadcast').params).toEqual([fx.raw]);
		sock.reply('blockchain.transaction.broadcast', fx.txid);
		expect(await p).toBe(fx.txid);
		b.close();
	});

	it('broadcast maps a server error to backend.rejected with the message', async () => {
		const { b, sock } = await connected();
		const p = b.broadcast(fromHex(fx.raw));
		const assertion = expect(p).rejects.toMatchObject({
			code: 'backend.rejected',
			detail: 'bad-txns-inputs-missingorspent'
		});
		await flush();
		sock.fail('blockchain.transaction.broadcast', 'bad-txns-inputs-missingorspent');
		await assertion;
		b.close();
	});

	it.each([
		[0.00001, 1],
		[0.00002, 2],
		[0.000011, 2],
		[0.00000001, 1],
		[0, 1]
	])('relayFeeRate converts %s GRS/kB to %s sat/vB', async (fee, expected) => {
		const { b, sock } = await connected();
		const p = b.relayFeeRate();
		await flush();
		expect(sock.last('blockchain.relayfee').params).toEqual([]);
		sock.reply('blockchain.relayfee', fee);
		expect(await p).toBe(expected);
		b.close();
	});

	it('matches three concurrent requests to out-of-order responses by id', async () => {
		const { b, sock } = await connected();
		const p1 = b.relayFeeRate();
		const p2 = b.getBlockTime(5);
		const p3 = b.getHistory(Uint8Array.from([9]));
		await flush();
		const r1 = sock.last('blockchain.relayfee');
		const r2 = sock.last('blockchain.block.header');
		const r3 = sock.last('blockchain.scripthash.get_history');
		expect(new Set([r1.id, r2.id, r3.id]).size).toBe(3);
		const header = new Uint8Array(80);
		new DataView(header.buffer).setUint32(68, 42, true);
		sock.push({ id: r3.id, result: [] });
		sock.push({ id: r1.id, result: 0.00003 });
		sock.push({ id: r2.id, result: hex(header) });
		expect(await Promise.all([p1, p2, p3])).toEqual([3, 42, []]);
		b.close();
	});
});

async function handshakeOn(s: FakeWebSocket, height = 1) {
	s.open();
	await flush();
	s.reply('server.version', ['x', '1.4']);
	await flush();
	s.reply('blockchain.headers.subscribe', { height, hex: '00' });
	await flush();
}

describe('hardening', () => {
	it('computes the scripthash independently (reversed sha256 of the script)', async () => {
		const { b, sock } = await connected();
		const script = fromHex('76a914' + '11'.repeat(20) + '88ac');
		const expected = Buffer.from(createHash('sha256').update(script).digest()).reverse().toString('hex');
		const p = b.getHistory(script);
		await flush();
		expect(sock.last('blockchain.scripthash.get_history').params).toEqual([expected]);
		sock.reply('blockchain.scripthash.get_history', []);
		await p;
		b.close();
	});

	it.each([[0.00001001, 2], [0.00999999, 1000], [0.01, 1000]])(
		'relayFeeRate accepts %s GRS/kB up to 1000 sat/vB',
		async (fee, expected) => {
			const { b, sock } = await connected();
			const p = b.relayFeeRate();
			await flush();
			sock.reply('blockchain.relayfee', fee);
			expect(await p).toBe(expected);
			b.close();
		}
	);

	it.each([[0.0100001], [5], [-1], ['0.00001'], [null], [1e999]])(
		'relayFeeRate rejects %s with backend.badData',
		async (fee) => {
			const { b, sock } = await connected();
			const p = b.relayFeeRate();
			const assertion = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
			await flush();
			sock.push(`{"id":${sock.last('blockchain.relayfee').id},"result":${JSON.stringify(fee)}}`);
			await assertion;
			b.close();
		}
	);

	it('backs off growingly when the server accepts and then kicks the client', async () => {
		const { b, sock } = await connected();
		await vi.advanceTimersByTimeAsync(5_000);
		sock.drop();
		for (const wait of [1, 2, 4, 8]) {
			const n = FakeWebSocket.instances.length;
			await vi.advanceTimersByTimeAsync(wait * 1000 - 1);
			expect(FakeWebSocket.instances).toHaveLength(n);
			await vi.advanceTimersByTimeAsync(1);
			expect(FakeWebSocket.instances).toHaveLength(n + 1);
			await handshakeOn(ws());
			await vi.advanceTimersByTimeAsync(5_000);
			ws().drop();
		}
		b.close();
	});

	it('close() rejects connect() waiters while a reconnect is pending', async () => {
		const b = createElectrumBackend('wss://example.invalid', FakeWebSocket as never);
		const first = b.connect();
		const firstAssertion = expect(first).rejects.toMatchObject({ code: 'backend.offline' });
		ws().drop();
		await firstAssertion;
		const second = b.connect(); // joins the pending reconnect
		const secondAssertion = expect(second).rejects.toMatchObject({ code: 'backend.offline' });
		b.close();
		await secondAssertion;
	});

	it('error detail is only the message, without control characters, capped at 200', async () => {
		const { b, sock } = await connected();
		const p = b.broadcast(fromHex(fx.raw));
		const assertion = expect(p).rejects.toMatchObject({
			code: 'backend.rejected',
			detail: 'a b' + 'x'.repeat(197)
		});
		await flush();
		sock.push({ id: sock.last('blockchain.transaction.broadcast').id, error: { code: 1, message: 'a\u0000b' + 'x'.repeat(500) } });
		await assertion;
		const p2 = b.relayFeeRate();
		const a2 = expect(p2).rejects.toMatchObject({ code: 'backend.badData', detail: 'unknown error' });
		await flush();
		sock.push({ id: sock.last('blockchain.relayfee').id, error: { code: 1 } });
		await a2;
		b.close();
	});

	it('abandons a socket right away when the handshake stalls or a ping fails', async () => {
		const b = createElectrumBackend('wss://example.invalid', FakeWebSocket as never);
		const statuses: ConnectionStatus[] = [];
		b.onStatus((s) => statuses.push(s));
		const p = b.connect();
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.offline' });
		const stalled = ws();
		stalled.close = () => {}; // half-open: never fires onclose
		stalled.open();
		await vi.advanceTimersByTimeAsync(15_000);
		await assertion;
		expect(statuses).toEqual(['connecting', 'offline']);
		await vi.advanceTimersByTimeAsync(1_000);
		const s2 = ws();
		expect(s2).not.toBe(stalled);
		await handshakeOn(s2);
		s2.close = () => {};
		await vi.advanceTimersByTimeAsync(60_000); // ping goes out, never answered
		await vi.advanceTimersByTimeAsync(15_000);
		expect(statuses.at(-1)).toBe('offline');
		b.close();
	});

	it('a throwing listener does not tear down the connection', async () => {
		const b = createElectrumBackend('wss://example.invalid', FakeWebSocket as never);
		b.onStatus(() => {
			throw new Error('boom');
		});
		b.onNewBlock(() => {
			throw new Error('boom');
		});
		const p = b.connect();
		await handshakeOn(ws(), 5);
		await p;
		const r = b.relayFeeRate();
		await flush();
		ws().reply('blockchain.relayfee', 0.00001);
		expect(await r).toBe(1);
		b.close();
	});

	it('rejects headers that are not exactly 80 bytes', async () => {
		for (const len of [81, 79]) {
			const { b, sock } = await connected();
			const p = b.getBlockTime(1);
			const assertion = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
			await flush();
			sock.reply('blockchain.block.header', '00'.repeat(len));
			await assertion;
			b.close();
		}
	});

	it('rejects a negative or fractional tx_pos', async () => {
		for (const pos of [-1, 1.5]) {
			const { b, sock } = await connected();
			const p = b.listUnspent(Uint8Array.from([1]));
			const assertion = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
			await flush();
			sock.reply('blockchain.scripthash.listunspent', [
				{ tx_hash: 'cc'.repeat(32), tx_pos: pos, height: 1, value: 1 }
			]);
			await assertion;
			b.close();
		}
	});

	it('broadcast rejects a server txid that differs from the local one', async () => {
		const { b, sock } = await connected();
		const p = b.broadcast(fromHex(fx.raw));
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
		await flush();
		sock.reply('blockchain.transaction.broadcast', other.txid);
		await assertion;
		b.close();
	});

	it('broadcast rejects unparsable bytes without contacting the server', async () => {
		const { b, sock } = await connected();
		await expect(b.broadcast(Uint8Array.from([1, 2, 3]))).rejects.toMatchObject({
			code: 'backend.badData'
		});
		expect(sock.sent.some((r) => r.method === 'blockchain.transaction.broadcast')).toBe(false);
		b.close();
	});

	it('ignores a reply that arrives after the request timed out', async () => {
		const { b, sock } = await connected();
		const p = b.relayFeeRate();
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.timeout' });
		await flush();
		const id = sock.last('blockchain.relayfee').id;
		await vi.advanceTimersByTimeAsync(15_000);
		await assertion;
		sock.push({ id, result: 0.00001 }); // late: must not throw or resolve anything
		const p2 = b.relayFeeRate();
		await flush();
		sock.reply('blockchain.relayfee', 0.00002);
		expect(await p2).toBe(2);
		b.close();
	});

	it('ignores frames from a socket that has been replaced', async () => {
		const { b, sock } = await connected();
		const heights: number[] = [];
		b.onNewBlock((h) => heights.push(h));
		sock.drop();
		await vi.advanceTimersByTimeAsync(1_000);
		const fresh = ws();
		await handshakeOn(fresh, 200);
		expect(heights).toEqual([200]);
		sock.push({ method: 'blockchain.headers.subscribe', params: [{ height: 999, hex: '00' }] });
		const p = b.relayFeeRate();
		await flush();
		sock.push({ id: fresh.last('blockchain.relayfee').id, result: 0.0009 });
		fresh.reply('blockchain.relayfee', 0.00001);
		expect(await p).toBe(1);
		expect(heights).toEqual([200]);
		b.close();
	});
});

describe('robustness', () => {
	it('ignores non-JSON frames and stays alive', async () => {
		const { b, sock } = await connected();
		const p = b.relayFeeRate();
		await flush();
		sock.push('this is not json');
		sock.push('null');
		sock.push('[1,2');
		sock.push({ id: 99999, result: 1 });
		sock.reply('blockchain.relayfee', 0.00001);
		expect(await p).toBe(1);
		b.close();
	});

	it('fails the request, and stays alive, when a frame is larger than the cap', async () => {
		const { b, sock } = await connected();
		const p = b.getBlockTime(5);
		await flush();
		const id = sock.last('blockchain.block.header').id;
		const huge = `{"jsonrpc":"2.0","id":${id},"result":"${'0'.repeat(MAX_FRAME_CHARS + 1)}"}`;
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.badData' });
		sock.push(huge);
		await assertion;
		const q = b.relayFeeRate();
		await flush();
		sock.reply('blockchain.relayfee', 0.00001);
		expect(await q).toBe(1);
		b.close();
	});

	it('ignores an oversized frame that cannot be matched to a request', async () => {
		const { b, sock } = await connected();
		sock.push(`[${'1,'.repeat(MAX_FRAME_CHARS)}1]`);
		const p = b.relayFeeRate();
		await flush();
		sock.reply('blockchain.relayfee', 0.00001);
		expect(await p).toBe(1);
		b.close();
	});

	it('rejects a history or unspent list with more rows than the cap', async () => {
		const { b, sock } = await connected();
		const rows = (n: number, f: (i: number) => object) => Array.from({ length: n }, (_, i) => f(i));
		const h = b.getHistory(Uint8Array.of(1));
		await flush();
		const a1 = expect(h).rejects.toMatchObject({ code: 'backend.badData' });
		sock.reply('blockchain.scripthash.get_history', rows(MAX_ROWS + 1, () => ({ tx_hash: 'aa'.repeat(32), height: 1 })));
		await a1;
		const u = b.listUnspent(Uint8Array.of(1));
		await flush();
		const a2 = expect(u).rejects.toMatchObject({ code: 'backend.badData' });
		sock.reply(
			'blockchain.scripthash.listunspent',
			rows(MAX_ROWS + 1, () => ({ tx_hash: 'aa'.repeat(32), tx_pos: 0, height: 1, value: 1 }))
		);
		await a2;
		b.close();
	});

	it('times out an unanswered request after 15 seconds', async () => {
		const { b } = await connected();
		const p = b.relayFeeRate();
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.timeout' });
		await vi.advanceTimersByTimeAsync(14_999);
		await vi.advanceTimersByTimeAsync(1);
		await assertion;
		b.close();
	});

	it('reconnects with backoff, resubscribes, and fails requests while offline', async () => {
		const { b, sock } = await connected();
		const statuses: ConnectionStatus[] = [];
		const heights: number[] = [];
		b.onStatus((s) => statuses.push(s));
		b.onNewBlock((h) => heights.push(h));

		const inflight = b.relayFeeRate();
		const inflightAssertion = expect(inflight).rejects.toMatchObject({ code: 'backend.offline' });
		await flush();
		sock.drop();
		await inflightAssertion;
		expect(statuses).toEqual(['offline']);
		await expect(b.relayFeeRate()).rejects.toMatchObject({ code: 'backend.offline' });

		// first retry after 1s
		await vi.advanceTimersByTimeAsync(999);
		expect(FakeWebSocket.instances).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(FakeWebSocket.instances).toHaveLength(2);
		expect(statuses).toEqual(['offline', 'connecting']);

		// second attempt fails before opening: next retry after 2s
		ws().drop();
		await vi.advanceTimersByTimeAsync(1_999);
		expect(FakeWebSocket.instances).toHaveLength(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(FakeWebSocket.instances).toHaveLength(3);

		const sock3 = ws();
		sock3.open();
		await flush();
		sock3.reply('server.version', ['ElectrumX 1.15.0', '1.4']);
		await flush();
		expect(sock3.last('blockchain.headers.subscribe')).toBeDefined();
		sock3.reply('blockchain.headers.subscribe', { height: 150, hex: '00' });
		await flush();
		expect(statuses.at(-1)).toBe('connected');
		expect(heights).toEqual([150]);

		const p = b.relayFeeRate();
		await flush();
		sock3.reply('blockchain.relayfee', 0.00001);
		expect(await p).toBe(1);
		b.close();
	});

	it('caps the backoff at 30 seconds and resets it after a successful handshake', async () => {
		const { b, sock } = await connected();
		sock.drop();
		for (const wait of [1, 2, 4, 8, 16, 30, 30]) {
			const n = FakeWebSocket.instances.length;
			await vi.advanceTimersByTimeAsync(wait * 1000 - 1);
			expect(FakeWebSocket.instances).toHaveLength(n);
			await vi.advanceTimersByTimeAsync(1);
			expect(FakeWebSocket.instances).toHaveLength(n + 1);
			ws().drop();
		}
		// a successful handshake resets the delay to 1s
		await vi.advanceTimersByTimeAsync(30_000);
		const s = ws();
		s.open();
		await flush();
		s.reply('server.version', ['x', '1.4']);
		await flush();
		s.reply('blockchain.headers.subscribe', { height: 1, hex: '00' });
		await flush();
		await vi.advanceTimersByTimeAsync(30_000);
		s.drop();
		const n = FakeWebSocket.instances.length;
		await vi.advanceTimersByTimeAsync(1_000);
		expect(FakeWebSocket.instances).toHaveLength(n + 1);
		b.close();
	});

	it('close() stops reconnecting and fails pending requests', async () => {
		const { b } = await connected();
		const p = b.relayFeeRate();
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.offline' });
		await flush();
		b.close();
		await assertion;
		await vi.advanceTimersByTimeAsync(120_000);
		expect(FakeWebSocket.instances).toHaveLength(1);
	});

	it('connect() rejects with backend.offline when the first attempt fails', async () => {
		const b = createElectrumBackend('wss://example.invalid', FakeWebSocket as never);
		const p = b.connect();
		const assertion = expect(p).rejects.toMatchObject({ code: 'backend.offline' });
		ws().drop();
		await assertion;
		b.close();
	});
});

describe('per coin', () => {
	const multicoin = JSON.parse(readFileSync(new URL('../../../tests/fixtures/multicoin.json', import.meta.url), 'utf8')) as {
		headers: Record<'btc' | 'doge', { header: string; next: string }>;
	};
	const open = async (chain: Chain, servers: string | readonly string[] = 'wss://example.invalid') => {
		const b = createElectrumBackendOn(chain, servers, FakeWebSocket as never);
		const p = b.connect();
		await handshakeOn(ws());
		await p;
		return { b, sock: ws() };
	};
	const answer = async <T>(sock: FakeWebSocket, request: Promise<T>, method: string, result: unknown): Promise<T> => {
		await flush();
		sock.reply(method, result);
		return request;
	};

	it('takes the first 80 bytes of a Dogecoin header with merged-mining data', async () => {
		const { header, next } = multicoin.headers.doge;
		const { b, sock } = await open(CHAINS.doge);
		const hash = await answer(sock, b.getBlockHash(5), 'blockchain.block.header', header);
		expect(hash).toBe(hex(fromHex(next).slice(4, 36).reverse()));
		const time = await answer(sock, b.getBlockTime(5), 'blockchain.block.header', header);
		expect(time).toBe(Buffer.from(header, 'hex').readUInt32LE(68));
		await expect(answer(sock, b.getBlockTime(5), 'blockchain.block.header', header.slice(0, 158))).rejects.toMatchObject({
			code: 'backend.badData'
		});
		b.close();
	});

	it.each([CHAINS.grs, CHAINS.btc, CHAINS.ltc])('$id takes exactly 80 bytes of header', async (chain) => {
		const { b, sock } = await open(chain);
		for (const length of [79, 81]) {
			await expect(answer(sock, b.getBlockTime(5), 'blockchain.block.header', '00'.repeat(length))).rejects.toMatchObject({
				code: 'backend.badData'
			});
		}
		b.close();
	});

	it('estimates the fee for 3 blocks, rounded up to sat/vB', async () => {
		const { b, sock } = await open(CHAINS.btc);
		expect(await answer(sock, b.estimateFeeRate(), 'blockchain.estimatefee', 0.00001359)).toBe(2);
		expect(sock.last('blockchain.estimatefee').params).toEqual([3]);
		for (const unknown of [-1, 0, null, '0.1']) {
			expect(await answer(sock, b.estimateFeeRate(), 'blockchain.estimatefee', unknown)).toBeNull();
		}
		const failed = b.estimateFeeRate();
		await flush();
		sock.fail('blockchain.estimatefee', 'no estimate');
		expect(await failed).toBeNull();
		b.close();
	});

	it.each([CHAINS.grs, CHAINS.doge])('$id never asks for an estimate', async (chain) => {
		const { b, sock } = await open(chain);
		expect(await b.estimateFeeRate()).toBeNull();
		expect(sock.sent.some((r) => r.method === 'blockchain.estimatefee')).toBe(false);
		b.close();
	});

	it("accepts Dogecoin's relay fee and bounds it", async () => {
		const { b, sock } = await open(CHAINS.doge);
		expect(await answer(sock, b.relayFeeRate(), 'blockchain.relayfee', 0.001)).toBe(100);
		expect(await answer(sock, b.relayFeeRate(), 'blockchain.relayfee', 1)).toBe(100_000);
		await expect(answer(sock, b.relayFeeRate(), 'blockchain.relayfee', 1.00001)).rejects.toMatchObject({
			code: 'backend.badData'
		});
		b.close();
	});

	it('bounds a listed value by the most the coin can have', async () => {
		const row = (value: number) => [{ tx_hash: 'cc'.repeat(32), tx_pos: 0, height: 1, value }];
		const doge = await open(CHAINS.doge);
		// 200 million DOGE is above 2^53 koinu.
		const big = await answer(doge.sock, doge.b.listUnspent(new Uint8Array([1])), 'blockchain.scripthash.listunspent', row(2e16));
		expect(big[0].value).toBe(20_000_000_000_000_000n);
		doge.b.close();
		const btc = await open(CHAINS.btc);
		await expect(
			answer(btc.sock, btc.b.listUnspent(new Uint8Array([1])), 'blockchain.scripthash.listunspent', row(2.1e15 + 2))
		).rejects.toMatchObject({ code: 'backend.badData' });
		btc.b.close();
	});

	describe('server list', () => {
		const LIST = ['wss://a.invalid', 'wss://b.invalid', 'wss://c.invalid'];
		/** Runs the backoff until the next socket is opened (and no further: an unanswered one is abandoned in turn). */
		const reconnectAfter = async () => {
			const before = FakeWebSocket.instances.length;
			while (FakeWebSocket.instances.length === before) await vi.advanceTimersByTimeAsync(500);
			return ws().url;
		};

		it('moves to the next server when connecting fails, around the list', async () => {
			const b = createElectrumBackendOn(CHAINS.btc, LIST, FakeWebSocket as never);
			let changes = 0;
			b.onServerChange(() => changes++);
			b.connect().catch(() => {});
			expect(ws().url).toBe(LIST[0]);
			for (const next of [LIST[1], LIST[2], LIST[0]]) {
				ws().drop();
				expect(await reconnectAfter()).toBe(next);
			}
			expect(changes).toBeGreaterThanOrEqual(3);
			b.close();
		});

		it('stays on a server whose connection was stable', async () => {
			const { b, sock } = await open(CHAINS.btc, LIST);
			const change = vi.fn();
			b.onServerChange(change);
			await vi.advanceTimersByTimeAsync(30_000);
			sock.drop();
			expect(await reconnectAfter()).toBe(LIST[0]);
			expect(change).not.toHaveBeenCalled();
			b.close();
		});

		it('tells listeners before the requests on the old server fail', async () => {
			const { b, sock } = await open(CHAINS.btc, LIST);
			const order: string[] = [];
			b.onServerChange(() => order.push('server'));
			const request = b.relayFeeRate().catch(() => order.push('failed'));
			await flush();
			sock.drop();
			await request;
			expect(order).toEqual(['server', 'failed']);
			b.close();
		});

		it('never rotates a single server or one closed by the wallet', async () => {
			const one = await open(CHAINS.btc, ['wss://only.invalid']);
			const change = vi.fn();
			one.b.onServerChange(change);
			one.sock.drop();
			expect(await reconnectAfter()).toBe('wss://only.invalid');
			one.b.close();
			const many = await open(CHAINS.btc, LIST);
			many.b.onServerChange(change);
			many.b.close();
			expect(change).not.toHaveBeenCalled();
		});
	});
});
