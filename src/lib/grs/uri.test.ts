import { describe, expect, it } from 'vitest';
import { AddressError } from './address.js';
import { buildPaymentUri, buildShareLink, parsePaymentText } from './uri.js';

// m/84'/17'/0'/0/0 of the public BIP39 test mnemonic ("abandon ... about").
const ADDR = 'grs1qrm2uggqj846nljryvmuga56vtwfey0dtnc4z55';

describe('buildPaymentUri / buildShareLink', () => {
	it('builds with and without an amount', () => {
		expect(buildPaymentUri(ADDR)).toBe(`groestlcoin:${ADDR}`);
		expect(buildPaymentUri(ADDR, 150000000n)).toBe(`groestlcoin:${ADDR}?amount=1.5`);
		expect(buildPaymentUri(ADDR, 1n)).toBe(`groestlcoin:${ADDR}?amount=0.00000001`);
	});

	it('builds a share link and tolerates a trailing slash on the origin', () => {
		expect(buildShareLink('https://grs.gravex.app', ADDR, 150000000n)).toBe(
			`https://grs.gravex.app/pay#groestlcoin:${ADDR}?amount=1.5`
		);
		expect(buildShareLink('https://grs.gravex.app/', ADDR)).toBe(`https://grs.gravex.app/pay#groestlcoin:${ADDR}`);
	});
});

describe('parsePaymentText', () => {
	it('accepts a bare address', () => {
		expect(parsePaymentText(` ${ADDR}\n`)).toEqual({ address: ADDR });
	});

	it('accepts a URI with an amount', () => {
		expect(parsePaymentText(`groestlcoin:${ADDR}?amount=1.5`)).toEqual({ address: ADDR, amount: 150000000n });
	});

	it('accepts an upper-case URI (QR alphanumeric mode)', () => {
		expect(parsePaymentText(`GROESTLCOIN:${ADDR.toUpperCase()}`)).toEqual({ address: ADDR });
	});

	it('accepts a share link', () => {
		expect(parsePaymentText(`https://grs.gravex.app/pay#groestlcoin:${ADDR}?amount=2`)).toEqual({
			address: ADDR,
			amount: 200000000n
		});
		expect(parsePaymentText(`https://grs.gravex.app/pay#groestlcoin:${ADDR}`)).toEqual({ address: ADDR });
	});

	it('round-trips with the builders', () => {
		expect(parsePaymentText(buildShareLink('https://x.example', ADDR, 12345n))).toEqual({
			address: ADDR,
			amount: 12345n
		});
	});

	it('ignores an unparsable amount and unknown parameters', () => {
		expect(parsePaymentText(`groestlcoin:${ADDR}?amount=abc`)).toEqual({ address: ADDR });
		expect(parsePaymentText(`groestlcoin:${ADDR}?label=x&amount=1`)).toEqual({
			address: ADDR,
			amount: 100000000n
		});
	});

	it('rejects other networks and garbage with AddressError', () => {
		const bad = ['bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', 'hello', '', 'groestlcoin:'];
		for (const text of bad) expect(() => parsePaymentText(text)).toThrow(AddressError);
	});
});
