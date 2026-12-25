import { CHAINS } from '../chains.js';
import { randomBytes } from 'node:crypto';
import { bech32, bech32m } from 'bech32'; // test-only: crafts negative vectors
import bs58grscheck from 'bs58grscheck';
import { address, initEccLib, networks, payments } from 'groestlcoinjs-lib';
import * as ecc from 'tiny-secp256k1';
import { describe, expect, it } from 'vitest';
import { base58 } from '@scure/base';
import {
	AddressError,
	decodeAddress as decodeAddressOn,
	encodeAddress as encodeAddressOn,
	p2pkhScript,
	p2shP2wpkhScript,
	p2trScript,
	p2wpkhScript
} from './address.js';
import { groestlChecksum, hash160, sha256, taggedHash } from './hash.js';

const GRS = CHAINS.grs;
const encodeAddress = (script: Uint8Array) => encodeAddressOn(GRS, script);
const decodeAddress = (input: string) => decodeAddressOn(GRS, input);

initEccLib(ecc);
const net = networks.bitcoin; // groestlcoinjs-lib's mainnet: bech32 'grs', pubKeyHash 36, scriptHash 5
const hex = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
// Compressed pubkeys of the well-known secret keys 1, 2, 3.
const PUBKEYS = [
	'0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
	'02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5',
	'02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9'
].map(hex);

const code = (fn: () => unknown) => {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(AddressError);
		return (e as AddressError).code;
	}
	throw new Error('did not throw');
};

describe('oracle sanity', () => {
	it('uses grs network constants', () => {
		expect(net.bech32).toBe('grs');
		expect(net.pubKeyHash).toBe(36);
		expect(net.scriptHash).toBe(5);
	});
});

describe('encodeAddress matches groestlcoinjs-lib', () => {
	for (const [i, pk] of PUBKEYS.entries()) {
		const buf = Buffer.from(pk);
		it(`pubkey ${i}: p2pkh`, () => {
			const expected = payments.p2pkh({ pubkey: buf, network: net }).address!;
			expect(encodeAddress(p2pkhScript(pk))).toBe(expected);
			expect(expected[0]).toBe('F');
		});
		it(`pubkey ${i}: p2sh-p2wpkh`, () => {
			const expected = payments.p2sh({
				redeem: payments.p2wpkh({ pubkey: buf, network: net }),
				network: net
			}).address!;
			expect(encodeAddress(p2shP2wpkhScript(pk))).toBe(expected);
			expect(expected[0]).toBe('3');
		});
		it(`pubkey ${i}: p2wpkh`, () => {
			const expected = payments.p2wpkh({ pubkey: buf, network: net }).address!;
			expect(encodeAddress(p2wpkhScript(pk))).toBe(expected);
			expect(expected.startsWith('grs1q')).toBe(true);
		});
		it(`pubkey ${i}: p2tr (x-only output key)`, () => {
			const x = pk.slice(1);
			const expected = payments.p2tr({ pubkey: Buffer.from(x), network: net }).address!;
			expect(encodeAddress(p2trScript(x))).toBe(expected);
			expect(expected.startsWith('grs1p')).toBe(true);
		});
	}
});

describe('decodeAddress', () => {
	it('round-trips all five script types and matches the oracle script', () => {
		const pk = PUBKEYS[0];
		const wsh = Uint8Array.from([0, 32, ...randomBytes(32)]);
		const scripts = [
			['p2pkh', p2pkhScript(pk)],
			['p2sh', p2shP2wpkhScript(pk)],
			['p2wpkh', p2wpkhScript(pk)],
			['p2wsh', wsh],
			['p2tr', p2trScript(pk.slice(1))]
		] as const;
		for (const [type, script] of scripts) {
			const decoded = decodeAddress(encodeAddress(script));
			expect(decoded.type).toBe(type);
			expect(decoded.script).toEqual(script);
			if (type !== 'p2tr') {
				const addr = encodeAddress(script);
				expect(Uint8Array.from(address.toOutputScript(addr, net))).toEqual(script);
			}
		}
	});

	it('accepts upper-case bech32 and surrounding whitespace', () => {
		const a = encodeAddress(p2wpkhScript(PUBKEYS[1]));
		expect(decodeAddress(a.toUpperCase()).script).toEqual(p2wpkhScript(PUBKEYS[1]));
		expect(decodeAddress(`  \n${a}\t `).script).toEqual(p2wpkhScript(PUBKEYS[1]));
		const f = encodeAddress(p2pkhScript(PUBKEYS[1]));
		expect(decodeAddress(` ${f} `).type).toBe('p2pkh');
	});

	it('rejects mixed-case bech32 as invalid', () => {
		const a = encodeAddress(p2wpkhScript(PUBKEYS[1]));
		const mixed = a.slice(0, 6) + a.slice(6).toUpperCase().slice(0, 3) + a.slice(9);
		expect(mixed).not.toBe(a);
		expect(mixed).not.toBe(a.toUpperCase());
		expect(code(() => decodeAddress(mixed))).toBe('address.invalid');
	});

	it('rejects other networks', () => {
		// BIP173 example mainnet Bitcoin address
		expect(code(() => decodeAddress('bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4'))).toBe(
			'address.network'
		);
		const testnet = payments.p2wpkh({
			pubkey: Buffer.from(PUBKEYS[0]),
			network: networks.testnet
		}).address!;
		expect(testnet.startsWith('tgrs1')).toBe(true);
		expect(code(() => decodeAddress(testnet))).toBe('address.network');
		const testnetP2pkh = payments.p2pkh({
			pubkey: Buffer.from(PUBKEYS[0]),
			network: networks.testnet
		}).address!;
		expect(code(() => decodeAddress(testnetP2pkh))).toBe('address.network');
	});

	it('flags a Bitcoin base58 address as a checksum failure', () => {
		expect(code(() => decodeAddress('1BoatSLRHtKNngkdXEeobR76b53LETtpyT'))).toBe(
			'address.checksum'
		);
	});

	it('flags a corrupted last character as a checksum failure', () => {
		const a = encodeAddress(p2wpkhScript(PUBKEYS[0]));
		const bad = a.slice(0, -1) + (a.endsWith('q') ? 'p' : 'q');
		expect(code(() => decodeAddress(bad))).toBe('address.checksum');
		const f = encodeAddress(p2pkhScript(PUBKEYS[0]));
		const badF = f.slice(0, -1) + (f.endsWith('2') ? '3' : '2');
		expect(code(() => decodeAddress(badF))).toBe('address.checksum');
	});

	it('rejects witness version 2', () => {
		const v2 = bech32m.encode('grs', [2, ...bech32m.toWords(randomBytes(32))]);
		expect(code(() => decodeAddress(v2))).toBe('address.witnessVersion');
	});

	it('requires bech32 for v0 and bech32m for v1', () => {
		const prog = randomBytes(20);
		const v0m = bech32m.encode('grs', [0, ...bech32m.toWords(prog)]);
		expect(code(() => decodeAddress(v0m))).toBe('address.checksum');
		const v1b = bech32.encode('grs', [1, ...bech32.toWords(randomBytes(32))]);
		expect(code(() => decodeAddress(v1b))).toBe('address.checksum');
	});

	it('rejects wrong program lengths', () => {
		const w = (codec: typeof bech32, v: number, n: number) =>
			codec.encode('grs', [v, ...codec.toWords(randomBytes(n))]);
		for (const n of [16, 33]) {
			expect(code(() => decodeAddress(w(bech32, 0, n)))).toBe('address.invalid');
		}
		expect(code(() => decodeAddress(w(bech32m, 1, 20)))).toBe('address.invalid');
		for (const n of [20, 22]) {
			const payload = Buffer.concat([Buffer.from([36]), randomBytes(n - 1)]);
			expect(code(() => decodeAddress(bs58grscheck.encode(payload)))).toBe('address.invalid');
		}
	});

	it('rejects garbage', () => {
		for (const s of ['', '   ', 'hello', 'F0OIl', 'grs1']) {
			expect(code(() => decodeAddress(s))).toBe('address.invalid');
		}
	});
});

describe('script builders', () => {
	it('reject non-compressed pubkeys', () => {
		for (const fn of [p2pkhScript, p2wpkhScript, p2shP2wpkhScript]) {
			expect(code(() => fn(new Uint8Array(65).fill(4)))).toBe('address.invalid');
			expect(code(() => fn(new Uint8Array(32)))).toBe('address.invalid');
		}
	});
});

describe('groestlChecksum', () => {
	it('matches bs58grscheck for random payloads', () => {
		for (let i = 0; i < 20; i++) {
			const payload = randomBytes(1 + Math.floor(Math.random() * 40));
			const raw = base58.decode(bs58grscheck.encode(payload));
			expect(groestlChecksum(payload)).toEqual(raw.slice(-4));
		}
	});
});

describe('hash primitives', () => {
	it('sha256 and hash160 of empty input (well-known vectors)', () => {
		expect(Buffer.from(sha256(new Uint8Array())).toString('hex')).toBe(
			'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
		);
		expect(Buffer.from(hash160(new Uint8Array())).toString('hex')).toBe(
			'b472a266d0bd89c13706a4132ccfb16f7c3b9fcb'
		);
	});
	it('taggedHash matches the oracle taggedHash', async () => {
		const { crypto } = await import('groestlcoinjs-lib');
		const msg = randomBytes(40);
		const msg2 = randomBytes(5);
		const expected = crypto.taggedHash('TapTweak', Buffer.concat([msg, msg2]));
		expect(taggedHash('TapTweak', msg, msg2)).toEqual(Uint8Array.from(expected));
	});
});
