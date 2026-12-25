import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { mnemonicToSeed } from '../grs/keys.js';
import { settings } from '../settings.svelte.js';
import { storage } from '../storage.js';
import { FakeChain, TEST_MNEMONIC } from './fake-chain.test-util.js';
import { createWallet } from './wallet.svelte.js';

// Uses the real vault (one scrypt run) and checks what actually lands in IndexedDB.
it('stores no mnemonic word or seed bytes after create', async () => {
	settings.coin = 'grs';
	const chain = new FakeChain();
	const w = createWallet({ createBackend: () => chain });
	await w.init();
	await w.create(TEST_MNEMONIC, 'correct horse battery');
	await w.refresh();

	const db = await new Promise<IDBDatabase>((res, rej) => {
		const r = indexedDB.open('grs-wallet', 1);
		r.onsuccess = () => res(r.result);
		r.onerror = () => rej(r.error);
	});
	const keys = await new Promise<IDBValidKey[]>((res) => {
		const r = db.transaction('kv').objectStore('kv').getAllKeys();
		r.onsuccess = () => res(r.result);
	});
	const all: Record<string, unknown> = {};
	for (const k of keys) all[String(k)] = await storage.get(String(k));
	db.close();
	expect(Object.keys(all).sort()).toEqual(['snapshot', 'vault', 'xpubs', 'xpubs:btc', 'xpubs:doge', 'xpubs:ltc']);

	const text = JSON.stringify(all, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
	// The test mnemonic is 11 x "abandon" + "about"; every one of its words must be absent.
	expect(text).not.toContain('abandon');
	expect(text).not.toContain('about');
	const seedHex = Buffer.from(mnemonicToSeed(TEST_MNEMONIC)).toString('hex');
	expect(text).not.toContain(seedHex);
	expect(text).not.toContain(seedHex.slice(0, 32));
	expect(text).not.toContain('correct horse');
}, 30_000);
