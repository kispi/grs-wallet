import { CHAINS } from '../chains.js';
import BIP32Factory from 'bip32';
import { initEccLib, networks, payments } from 'groestlcoinjs-lib';
import * as ecc from 'tiny-secp256k1';
import { describe, expect, it } from 'vitest';
import { TAPROOT_RECEIVE } from './params.js';
import {
	ACCOUNT_KINDS,
	MnemonicError,
	accountXpub as accountXpubOn,
	deriveOutput as deriveOutputOn,
	derivePrivateKey as derivePrivateKeyOn,
	generateMnemonic,
	mnemonicToSeed,
	normalizeMnemonic,
	parseMnemonic,
	taprootTweak,
	type AccountKind
} from './keys.js';

const GRS = CHAINS.grs;
const accountXpub = (seed: Uint8Array, kind: AccountKind) => accountXpubOn(GRS, seed, kind);
const deriveOutput = (xpub: string | undefined, kind: AccountKind, branch: 0 | 1, index: number) =>
	deriveOutputOn(GRS, xpub!, kind, branch, index);
const derivePrivateKey = (seed: Uint8Array, kind: AccountKind, branch: 0 | 1, index: number) =>
	derivePrivateKeyOn(GRS, seed, kind, branch, index);

initEccLib(ecc);
const bip32 = BIP32Factory(ecc);
const net = networks.bitcoin; // groestlcoinjs-lib mainnet: bech32 'grs', pubKeyHash 36, scriptHash 5

const VECTOR = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const VECTOR_24 =
	'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon art';
const PURPOSE: Record<AccountKind, number> = { p2pkh: 44, 'p2sh-p2wpkh': 49, p2wpkh: 84, p2tr: 86 };

// Oracle side: independent BIP32 implementation (bip32 + tiny-secp256k1), addresses from groestlcoinjs-lib.
function oracleAddress(seed: Uint8Array, kind: AccountKind, chain: number, index: number): string {
	const node = bip32.fromSeed(Buffer.from(seed)).derivePath(`m/${PURPOSE[kind]}'/17'/0'/${chain}/${index}`);
	const pubkey = Buffer.from(node.publicKey);
	let out: string | undefined;
	if (kind === 'p2pkh') out = payments.p2pkh({ pubkey, network: net }).address;
	else if (kind === 'p2wpkh') out = payments.p2wpkh({ pubkey, network: net }).address;
	else if (kind === 'p2sh-p2wpkh')
		out = payments.p2sh({ redeem: payments.p2wpkh({ pubkey, network: net }), network: net }).address;
	else out = payments.p2tr({ internalPubkey: pubkey.subarray(1), network: net }).address;
	return out!;
}

const seed = mnemonicToSeed(VECTOR);
const POSITIONS: [0 | 1, number][] = [
	[0, 0],
	[0, 1],
	[1, 0]
];

describe('kinds', () => {
	it('lists kinds in order, receive excludes p2pkh', () => {
		expect(ACCOUNT_KINDS).toEqual(['p2wpkh', 'p2tr', 'p2sh-p2wpkh', 'p2pkh']);
		// Literal on purpose: flipping TAPROOT_RECEIVE must be a conscious change that also updates this test.
		expect(TAPROOT_RECEIVE).toBe(false);
		expect(GRS.receiveKinds).toEqual(['p2wpkh', 'p2sh-p2wpkh']);
	});
});

describe('derivation vs independent oracle', () => {
	it('pins the m/84h/17h/0h/0/0 address of the test mnemonic', () => {
		const xpub = accountXpub(seed, 'p2wpkh');
		expect(deriveOutput(xpub, 'p2wpkh', 0, 0).address).toBe(oracleAddress(seed, 'p2wpkh', 0, 0));
		expect(deriveOutput(xpub, 'p2wpkh', 0, 0).address).toBe('grs1qrm2uggqj846nljryvmuga56vtwfey0dtnc4z55');
	});

	for (const kind of ACCOUNT_KINDS) {
		it(`${kind}: addresses match`, () => {
			const xpub = accountXpub(seed, kind);
			expect(xpub.startsWith('xpub')).toBe(true);
			for (const [chain, index] of POSITIONS)
				expect(deriveOutput(xpub, kind, chain, index).address).toBe(oracleAddress(seed, kind, chain, index));
		});

		it(`${kind}: private key matches output pubkey`, () => {
			const xpub = accountXpub(seed, kind);
			for (const [chain, index] of POSITIONS) {
				const priv = derivePrivateKey(seed, kind, chain, index);
				expect(priv.length).toBe(32);
				expect(Buffer.from(ecc.pointFromScalar(priv, true)!)).toEqual(
					Buffer.from(deriveOutput(xpub, kind, chain, index).pubkey)
				);
			}
		});
	}

	it('p2tr script commits to the tweaked key', () => {
		const out = deriveOutput(accountXpub(seed, 'p2tr'), 'p2tr', 0, 0);
		expect(out.pubkey.length).toBe(33);
		const { outputKey } = taprootTweak(out.pubkey.slice(1));
		expect(Buffer.from(out.script)).toEqual(Buffer.concat([Buffer.from([0x51, 0x20]), Buffer.from(outputKey)]));
	});
});

describe('taprootTweak', () => {
	it('matches groestlcoinjs-lib', () => {
		const xonly = Buffer.from(
			bip32.fromSeed(Buffer.from(seed)).derivePath("m/86'/17'/0'/0/0").publicKey.subarray(1)
		);
		const { outputKey } = taprootTweak(xonly);
		expect(Buffer.from(outputKey)).toEqual(payments.p2tr({ internalPubkey: xonly, network: net }).pubkey);
	});
});

describe('mnemonic', () => {
	it('normalizes whitespace, case and full-width spaces', () => {
		const messy = '  Abandon ABANDON\n abandon　abandon abandon abandon abandon abandon abandon abandon abandon about ';
		expect(normalizeMnemonic(messy)).toBe(VECTOR);
		expect(parseMnemonic(messy)).toBe(VECTOR);
	});

	const code = (fn: () => unknown) => {
		try {
			fn();
		} catch (e) {
			expect(e).toBeInstanceOf(MnemonicError);
			return (e as MnemonicError).code;
		}
		throw new Error('did not throw');
	};

	it('rejects bad mnemonics with codes', () => {
		expect(code(() => parseMnemonic(VECTOR.split(' ').slice(0, 11).join(' ')))).toBe('mnemonic.wordCount');
		expect(code(() => parseMnemonic(VECTOR.replace('about', 'zzzzzz')))).toBe('mnemonic.unknownWord');
		expect(code(() => parseMnemonic(VECTOR.replace('about', 'abandon')))).toBe('mnemonic.checksum');
	});

	it('accepts the 24-word vector', () => {
		expect(parseMnemonic(VECTOR_24)).toBe(VECTOR_24);
	});

	it('generates a valid 12-word mnemonic', () => {
		const m = generateMnemonic();
		expect(m.split(' ')).toHaveLength(12);
		expect(parseMnemonic(m)).toBe(m);
	});

	it('derives the BIP39 vector seed', () => {
		expect(Buffer.from(seed).toString('hex')).toBe(
			'5eb00bbddcf069084889a8ab9155568165f5c453ccb85e70811aaed6f6da5fc19a5ac40b389cd370d086206dec8aa6c43daea6690f20ad3d8d48b2d2ce9e38e4'
		);
	});
});
