import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeServer } from './probe.js';
import type { ChainBackend } from './types.js';

function fake(connect: () => Promise<void>) {
	const close = vi.fn();
	return { backend: { connect, close } as unknown as ChainBackend, close };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('probeServer', () => {
	it('is true when the handshake completes, and closes the probe', async () => {
		const f = fake(() => Promise.resolve());
		const create = vi.fn(() => f.backend);
		await expect(probeServer('wss://a.test', create)).resolves.toBe(true);
		expect(create).toHaveBeenCalledWith('wss://a.test');
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it('is false when connecting fails, and closes the probe', async () => {
		const f = fake(() => Promise.reject(new Error('offline')));
		await expect(probeServer('wss://a.test', () => f.backend)).resolves.toBe(false);
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it('is false after 5 seconds without an answer, and closes the probe', async () => {
		const f = fake(() => new Promise<void>(() => {}));
		const result = probeServer('wss://a.test', () => f.backend);
		await vi.advanceTimersByTimeAsync(4_999);
		expect(f.close).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		await expect(result).resolves.toBe(false);
		expect(f.close).toHaveBeenCalledTimes(1);
	});

	it('is false when the backend cannot even be created', async () => {
		await expect(
			probeServer('wss://a.test', () => {
				throw new Error('bad url');
			})
		).resolves.toBe(false);
	});
});
