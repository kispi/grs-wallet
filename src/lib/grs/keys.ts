import { secp256k1 } from '@noble/curves/secp256k1.js';
import { bytesToNumberBE } from '@noble/curves/utils.js';
import { concatBytes } from '@noble/hashes/utils.js';
import { HDKey } from '@scure/bip32';
import { generateMnemonic as bip39Generate, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { encodeAddress, p2pkhScript, p2shP2wpkhScript, p2trScript, p2wpkhScript } from './address.js';
import { taggedHash } from './hash.js';
import { GRS, TAPROOT_RECEIVE } from './params.js';

export type AccountKind = 'p2wpkh' | 'p2tr' | 'p2sh-p2wpkh' | 'p2pkh';
export const ACCOUNT_KINDS: AccountKind[] = ['p2wpkh', 'p2tr', 'p2sh-p2wpkh', 'p2pkh'];
/** Kinds used for new receive addresses; p2pkh is watch/spend only. */
export const RECEIVE_KINDS: AccountKind[] = (['p2wpkh', 'p2tr', 'p2sh-p2wpkh'] as AccountKind[]).filter(
	(k) => TAPROOT_RECEIVE || k !== 'p2tr'
);

const PURPOSE: Record<AccountKind, number> = { p2pkh: 44, 'p2sh-p2wpkh': 49, p2wpkh: 84, p2tr: 86 };

export type MnemonicErrorCode = 'mnemonic.wordCount' | 'mnemonic.unknownWord' | 'mnemonic.checksum';

export class MnemonicError extends Error {
	code: MnemonicErrorCode;
	constructor(code: MnemonicErrorCode) {
		super(code);
		this.name = 'MnemonicError';
		this.code = code;
	}
}

export function generateMnemonic(): string {
	return bip39Generate(wordlist, 128);
}

/** NFKD, lowercase, every run of whitespace (incl. full-width) collapsed to one space. */
export function normalizeMnemonic(input: string): string {
	return input.normalize('NFKD').toLowerCase().split(/\s+/u).filter(Boolean).join(' ');
}

export function parseMnemonic(input: string): string {
	const m = normalizeMnemonic(input);
	const words = m.split(' ');
	if (![12, 15, 18, 21, 24].includes(words.length)) throw new MnemonicError('mnemonic.wordCount');
	const known = new Set(wordlist);
	if (words.some((w) => !known.has(w))) throw new MnemonicError('mnemonic.unknownWord');
	if (!validateMnemonic(m, wordlist)) throw new MnemonicError('mnemonic.checksum');
	return m;
}

/** BIP39 seed, no passphrase. */
export function mnemonicToSeed(mnemonic: string): Uint8Array {
	return mnemonicToSeedSync(mnemonic);
}

const accountPath = (kind: AccountKind) => `m/${PURPOSE[kind]}'/${GRS.coinType}'/0'`;

/** Account-level xpub (version 0x0488B21E) at m/purpose'/17'/0'. */
export function accountXpub(seed: Uint8Array, kind: AccountKind): string {
	return HDKey.fromMasterSeed(seed).derive(accountPath(kind)).publicExtendedKey;
}

/** BIP341 key-path-only tweak (no script tree) of an x-only internal key. */
export function taprootTweak(internalXOnly: Uint8Array): { outputKey: Uint8Array; tweak: Uint8Array } {
	if (internalXOnly.length !== 32) throw new Error('taproot: internal key must be 32 bytes');
	const tweak = taggedHash('TapTweak', internalXOnly);
	const { Point } = secp256k1;
	const lifted = Point.fromBytes(concatBytes(Uint8Array.of(2), internalXOnly));
	const outputKey = lifted.add(Point.BASE.multiply(bytesToNumberBE(tweak))).toBytes(true).slice(1);
	return { outputKey, tweak };
}

export function deriveOutput(
	xpub: string,
	kind: AccountKind,
	chain: 0 | 1,
	index: number
): { script: Uint8Array; address: string; pubkey: Uint8Array } {
	const pubkey = HDKey.fromExtendedKey(xpub).derive(`m/${chain}/${index}`).publicKey!;
	let script: Uint8Array;
	if (kind === 'p2pkh') script = p2pkhScript(pubkey);
	else if (kind === 'p2sh-p2wpkh') script = p2shP2wpkhScript(pubkey);
	else if (kind === 'p2wpkh') script = p2wpkhScript(pubkey);
	else script = p2trScript(taprootTweak(pubkey.slice(1)).outputKey);
	return { script, address: encodeAddress(script), pubkey };
}

/** Untweaked private key (for p2tr the tweak is applied at signing time). */
export function derivePrivateKey(seed: Uint8Array, kind: AccountKind, chain: 0 | 1, index: number): Uint8Array {
	return HDKey.fromMasterSeed(seed).derive(`${accountPath(kind)}/${chain}/${index}`).privateKey!;
}
