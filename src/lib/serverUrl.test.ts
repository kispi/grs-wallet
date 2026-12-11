import { describe, expect, it } from 'vitest';
import { validateServerUrl } from './serverUrl.js';

describe('validateServerUrl', () => {
	it('accepts wss://host:port and returns it unchanged', () => {
		expect(validateServerUrl('wss://electrum.example.test:50004')).toBe('wss://electrum.example.test:50004');
		expect(validateServerUrl('wss://electrum.example.test')).toBe('wss://electrum.example.test');
	});

	it('strips surrounding whitespace', () => {
		expect(validateServerUrl('  wss://electrum.example.test:50004\n')).toBe('wss://electrum.example.test:50004');
	});

	it('rejects plaintext and other schemes', () => {
		expect(validateServerUrl('ws://electrum.example.test:50004')).toBeNull();
		expect(validateServerUrl('https://electrum.example.test')).toBeNull();
		expect(validateServerUrl('tcp://electrum.example.test:50001')).toBeNull();
	});

	it('rejects text that is not a URL, an empty host, or embedded credentials', () => {
		expect(validateServerUrl('')).toBeNull();
		expect(validateServerUrl('   ')).toBeNull();
		expect(validateServerUrl('electrum.example.test:50004')).toBeNull();
		expect(validateServerUrl('wss://')).toBeNull();
		expect(validateServerUrl('wss://user:pw@electrum.example.test')).toBeNull();
		expect(validateServerUrl('wss://electrum.example.test:50004 extra')).toBeNull();
	});
});
