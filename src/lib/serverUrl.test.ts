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

describe('validateServerUrl normalisation and hostile input', () => {
	it('normalises case and a trailing slash', () => {
		expect(validateServerUrl('WSS://Electrum.Example.test:50004/')).toBe('wss://electrum.example.test:50004');
	});

	it('accepts an IPv6 literal', () => {
		expect(validateServerUrl('wss://[2001:db8::1]:50004')).toBe('wss://[2001:db8::1]:50004');
	});

	it('refuses paths, queries, fragments and credentials', () => {
		for (const bad of [
			'wss://host.test/path',
			'wss://host.test/?a=1',
			'wss://host.test/#x',
			'wss://host.test?',
			'wss://user:pass@host.test',
			'wss://user@host.test'
		])
			expect(validateServerUrl(bad), bad).toBeNull();
	});

	it('refuses other schemes, embedded whitespace and overlong text', () => {
		expect(validateServerUrl('javascript:alert(1)')).toBeNull();
		expect(validateServerUrl('wss://host.test\nevil.test')).toBeNull();
		expect(validateServerUrl('wss://ho st.test')).toBeNull();
		expect(validateServerUrl('wss://' + 'a'.repeat(200) + '.test')).toBeNull();
	});
});
