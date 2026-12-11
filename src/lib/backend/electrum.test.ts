import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256 } from '../grs/hash.js';
import { createElectrumBackend } from './electrum.js';
import { BackendError, type ChainBackend, type ConnectionStatus } from './types.js';

const fixtures = JSON.parse(
	readFileSync(new URL('../../../tests/fixtures/mainnet.json', import.meta.url), 'utf8')
) as { txs: Record<string, { txid: string; raw: string }> };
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
