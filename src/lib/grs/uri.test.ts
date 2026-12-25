import { CHAINS } from '../chains.js';
import { describe, expect, it } from 'vitest';
import { AddressError } from './address.js';
import {
	accountXpub as accountXpubOn,
	deriveOutput as deriveOutputOn,
	mnemonicToSeed,
	type AccountKind
} from './keys.js';
import {
	buildPaymentUri as buildPaymentUriOn,
	buildShareLink as buildShareLinkOn,
	parsePaymentText as parsePaymentTextOn,
	shareOrigin
} from './uri.js';

const GRS = CHAINS.grs;
const accountXpub = (seed: Uint8Array, kind: AccountKind) => accountXpubOn(GRS, seed, kind);
const deriveOutput = (xpub: string | undefined, kind: AccountKind, branch: 0 | 1, index: number) =>
	deriveOutputOn(GRS, xpub!, kind, branch, index);
const buildPaymentUri = (address: string, amount?: bigint) => buildPaymentUriOn(GRS, address, amount);
const buildShareLink = (origin: string, address: string, amount?: bigint) => buildShareLinkOn(GRS, origin, address, amount);
const parsePaymentText = (text: string) => parsePaymentTextOn(GRS, text);

// m/84'/17'/0'/0/0 of the public BIP39 test mnemonic ("abandon ... about").
const ADDR = 'grs1qrm2uggqj846nljryvmuga56vtwfey0dtnc4z55';

describe('buildPaymentUri / buildShareLink', () => {
	it('builds with and without an amount', () => {
		expect(buildPaymentUri(ADDR)).toBe(`groestlcoin:${ADDR}`);
		expect(buildPaymentUri(ADDR, 150000000n)).toBe(`groestlcoin:${ADDR}?amount=1.5`);
		expect(buildPaymentUri(ADDR, 1n)).toBe(`groestlcoin:${ADDR}?amount=0.00000001`);
	});

	it('builds a share link and tolerates a trailing slash on the origin', () => {
		expect(buildShareLink('https://wallet.gravex.app', ADDR, 150000000n)).toBe(
			`https://wallet.gravex.app/pay#groestlcoin:${ADDR}?amount=1.5`
		);
		expect(buildShareLink('https://wallet.gravex.app/', ADDR)).toBe(`https://wallet.gravex.app/pay#groestlcoin:${ADDR}`);
	});
});

describe('shareOrigin', () => {
	it('uses the page origin over http(s) and the hosted wallet otherwise', () => {
		expect(shareOrigin({ protocol: 'https:', origin: 'https://wallet.example' })).toBe('https://wallet.example');
		expect(shareOrigin({ protocol: 'http:', origin: 'http://localhost:5173' })).toBe('http://localhost:5173');
		expect(shareOrigin({ protocol: 'file:', origin: 'null' })).toBe('https://wallet.gravex.app');
		expect(buildShareLink(shareOrigin({ protocol: 'file:', origin: 'null' }), ADDR)).toBe(
			`https://wallet.gravex.app/pay#groestlcoin:${ADDR}`
		);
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
		expect(parsePaymentText(`https://wallet.gravex.app/pay#groestlcoin:${ADDR}?amount=2`)).toEqual({
			address: ADDR,
			amount: 200000000n
		});
		expect(parsePaymentText(`https://wallet.gravex.app/pay#groestlcoin:${ADDR}`)).toEqual({ address: ADDR });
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

	it('only takes a fragment from an http(s) .../pay URL; any other # is rejected', () => {
		const B = deriveAddr('p2pkh');
		const crafted = [
			`groestlcoin:${ADDR}?amount=1#groestlcoin:${B}`,
			`${ADDR}#groestlcoin:${B}`,
			`groestlcoin:${ADDR}#groestlcoin:${B}`,
			`https://wallet.gravex.app/other#groestlcoin:${B}`,
			`ftp://wallet.gravex.app/pay#groestlcoin:${B}`,
			`https://wallet.gravex.app/pay#${B}`,
			`https://wallet.gravex.app/pay#groestlcoin:${ADDR}#groestlcoin:${B}`,
			`groestlcoin:${ADDR}?label=a#b`
		];
		for (const text of crafted) expect(() => parsePaymentText(text), text).toThrow(AddressError);
		expect(parsePaymentText(`http://localhost:5173/pay#groestlcoin:${ADDR}`)).toEqual({ address: ADDR });
	});

	it('rejects duplicate amount parameters', () => {
		expect(() => parsePaymentText(`groestlcoin:${ADDR}?amount=1&amount=2`)).toThrow(AddressError);
		expect(() => parsePaymentText(`groestlcoin:${ADDR}?amount=1&amount=abc`)).toThrow(AddressError);
	});

	it('rejects unknown req- parameters (BIP21) and ignores other unknown ones', () => {
		expect(() => parsePaymentText(`groestlcoin:${ADDR}?req-foo=1`)).toThrow(AddressError);
		expect(() => parsePaymentText(`groestlcoin:${ADDR}?amount=1&req-x`)).toThrow(AddressError);
		expect(parsePaymentText(`groestlcoin:${ADDR}?foo=1&message=hi`)).toEqual({ address: ADDR });
	});
});

const seed = mnemonicToSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
function deriveAddr(kind: AccountKind): string {
	return deriveOutput(accountXpub(seed, kind), kind, 0, 0).address;
}

describe('address case handling', () => {
	it('returns base58 addresses byte-identical', () => {
		const p2pkh = deriveAddr('p2pkh');
		const p2sh = deriveAddr('p2sh-p2wpkh');
		expect(p2pkh[0]).toBe('F');
		expect(p2sh[0]).toBe('3');
		for (const a of [p2pkh, p2sh]) {
			expect(parsePaymentText(a)).toEqual({ address: a });
			expect(parsePaymentText(`groestlcoin:${a}?amount=1`)).toEqual({ address: a, amount: 100000000n });
		}
	});

	it('rejects lower-cased base58 addresses', () => {
		for (const a of [deriveAddr('p2pkh'), deriveAddr('p2sh-p2wpkh')]) {
			expect(() => parsePaymentText(a.toLowerCase())).toThrow(AddressError);
			expect(() => parsePaymentText(`groestlcoin:${a.toLowerCase()}`)).toThrow(AddressError);
		}
	});

	it('canonicalizes all-upper-case bech32 and rejects mixed case', () => {
		expect(parsePaymentText(ADDR.toUpperCase())).toEqual({ address: ADDR });
		const mixed = ADDR.slice(0, 10) + ADDR.slice(10, 11).toUpperCase() + ADDR.slice(11);
		expect(mixed).not.toBe(ADDR);
		expect(() => parsePaymentText(mixed)).toThrow(AddressError);
		expect(() => parsePaymentText(`groestlcoin:${mixed}`)).toThrow(AddressError);
	});

	it('refuses a p2tr address while sending to taproot is off, in every form', () => {
		const tr = deriveAddr('p2tr');
		expect(tr.startsWith('grs1p')).toBe(true);
		for (const text of [tr, tr.toUpperCase(), `groestlcoin:${tr}?amount=1`, buildShareLink('https://x.example', tr, 5n)])
			expect(() => parsePaymentText(text)).toThrow(expect.objectContaining({ code: 'address.taprootSend' }));
	});
});
