import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SERVER } from './backend/types.js';
import { settings } from './settings.svelte.js';

function fakeStorage(initial: Record<string, string> = {}) {
	const m = new Map(Object.entries(initial));
	return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

afterEach(() => vi.unstubAllGlobals());

describe('settings', () => {
	it('starts on BTC and remembers another coin', () => {
		vi.stubGlobal('localStorage', fakeStorage());
		settings.load();
		expect(settings.coin).toBe('btc');
		settings.coin = 'grs';
		settings.load();
		expect(settings.coin).toBe('grs');
		settings.coin = 'btc';
	});

	it('works without localStorage and defaults to the built-in server', () => {
		settings.load();
		expect(settings.serverUrl).toBe(DEFAULT_SERVER);
		settings.locale = 'en';
		expect(settings.locale).toBe('en');
	});

	it('persists and reloads values, and rejects a non-wss server', () => {
		const ls = fakeStorage();
		vi.stubGlobal('localStorage', ls);
		settings.serverUrl = 'wss://example.test:50004';
		settings.locale = 'ko';
		expect(() => (settings.serverUrl = 'ws://example.test')).toThrowError(
			expect.objectContaining({ code: 'settings.serverUrl' })
		);
		expect(() => (settings.serverUrl = 'nonsense')).toThrow();
		expect(settings.serverUrl).toBe('wss://example.test:50004');
		expect(JSON.parse(ls.m.get('grs-wallet:settings')!)).toEqual({
			locale: 'ko',
			serverUrl: 'wss://example.test:50004'
		});

		vi.stubGlobal(
			'localStorage',
			fakeStorage({ 'grs-wallet:settings': JSON.stringify({ locale: 'en', serverUrl: 'ws://evil.test' }) })
		);
		settings.load();
		expect(settings.locale).toBe('en');
		expect(settings.serverUrl).toBe('wss://example.test:50004'); // stored plaintext URL ignored, previous kept
	});

	it('moves a stored legacy default to the current default and does not store the default', () => {
		vi.stubGlobal('localStorage', fakeStorage());
		settings.serverUrl = 'wss://example.test:50004'; // leave a different value in memory first
		const ls = fakeStorage({
			'grs-wallet:settings': JSON.stringify({ locale: 'en', serverUrl: 'wss://electrum1.groestlcoin.org:50004' })
		});
		vi.stubGlobal('localStorage', ls);
		settings.load();
		expect(settings.serverUrl).toBe(DEFAULT_SERVER);
		settings.locale = 'ko';
		expect(JSON.parse(ls.m.get('grs-wallet:settings')!)).toEqual({ locale: 'ko' });
	});
});
