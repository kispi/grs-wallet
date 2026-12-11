import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { storage, StorageError } from './storage.js';

afterEach(async () => {
	vi.unstubAllGlobals();
	await storage.clear();
});

describe('storage', () => {
	it('round-trips structured values', async () => {
		await storage.set('k', { a: 1, b: ['x'] });
		expect(await storage.get('k')).toEqual({ a: 1, b: ['x'] });
	});

	it('returns undefined for a missing key', async () => {
		expect(await storage.get('missing')).toBeUndefined();
	});

	it('deletes and clears', async () => {
		await storage.set('a', 1);
		await storage.set('b', 2);
		await storage.delete('a');
		expect(await storage.get('a')).toBeUndefined();
		expect(await storage.get('b')).toBe(2);
		await storage.clear();
		expect(await storage.get('b')).toBeUndefined();
	});

	it('throws storage.unavailable without indexedDB', async () => {
		vi.stubGlobal('indexedDB', undefined);
		for (const op of [() => storage.get('k'), () => storage.set('k', 1)]) {
			await expect(op()).rejects.toMatchObject({ code: 'storage.unavailable' });
			await expect(op()).rejects.toBeInstanceOf(StorageError);
		}
	});
});
