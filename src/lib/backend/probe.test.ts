import { CHAINS } from '../chains.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENESIS_HASH } from '../grs/params.js';
import { probeServer as probeServerOn } from './probe.js';
import type { ChainBackend } from './types.js';

const GRS = CHAINS.grs;
const probeServer = (url: string, create: Parameters<typeof probeServerOn>[2]) => probeServerOn(GRS, url, create);

function fake(connect: () => Promise<void>, getBlockHash: (h: number) => Promise<string> = async () => GENESIS_HASH) {
	const close = vi.fn();
	return { backend: { connect, close, getBlockHash } as unknown as ChainBackend, close };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('probeServer', () => {
	it("is 'ok' when the handshake completes and block 0 is the Groestlcoin genesis, and closes the probe", async () => {
		const get = vi.fn(async () => GENESIS_HASH);
		const f = fake(() => Promise.resolve(), get);
		const create = vi.fn(() => f.backend);
		await expect(probeServer('wss://a.test', create)).resolves.toBe('ok');
		expect(create).toHaveBeenCalledWith(GRS, 'wss://a.test');
		expect(get).toHaveBeenCalledWith(0);
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it("is 'wrongNetwork' for a server on another chain, and closes the probe", async () => {
		const f = fake(() => Promise.resolve(), async () => '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f');
		await expect(probeServer('wss://a.test', () => f.backend)).resolves.toBe('wrongNetwork');
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it("is 'unreachable' when connecting fails, and closes the probe", async () => {
		const f = fake(() => Promise.reject(new Error('offline')));
		await expect(probeServer('wss://a.test', () => f.backend)).resolves.toBe('unreachable');
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it("is 'unreachable' when the genesis lookup fails", async () => {
		const f = fake(() => Promise.resolve(), () => Promise.reject(new Error('bad')));
		await expect(probeServer('wss://a.test', () => f.backend)).resolves.toBe('unreachable');
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it("is 'unreachable' after 5 seconds without an answer, and closes the probe", async () => {
		const f = fake(() => new Promise<void>(() => {}));
		const result = probeServer('wss://a.test', () => f.backend);
		await vi.advanceTimersByTimeAsync(4_999);
		expect(f.close).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		await expect(result).resolves.toBe('unreachable');
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it("is 'unreachable' when the genesis lookup stalls past the limit", async () => {
		const f = fake(() => Promise.resolve(), () => new Promise<string>(() => {}));
		const result = probeServer('wss://a.test', () => f.backend);
		await vi.advanceTimersByTimeAsync(5_000);
		await expect(result).resolves.toBe('unreachable');
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it("is 'unreachable' when the backend cannot even be created", async () => {
		await expect(
			probeServer('wss://a.test', () => {
				throw new Error('bad url');
			})
		).resolves.toBe('unreachable');
	});
});
