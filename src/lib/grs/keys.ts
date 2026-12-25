import { secp256k1 } from '@noble/curves/secp256k1.js';
import { bytesToNumberBE } from '@noble/curves/utils.js';
import { concatBytes } from '@noble/hashes/utils.js';
import { HDKey } from '@scure/bip32';
import { generateMnemonic as bip39Generate, mnemonicToSeedSync, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { encodeAddress, p2pkhScript, p2shP2wpkhScript, p2trScript, p2wpkhScript } from './address.js';
import type { Chain } from '../chains.js';
import { taggedHash } from './hash.js';

export type AccountKind = 'p2wpkh' | 'p2tr' | 'p2sh-p2wpkh' | 'p2pkh';
export const ACCOUNT_KINDS: AccountKind[] = ['p2wpkh', 'p2tr', 'p2sh-p2wpkh', 'p2pkh'];
/** Account xpubs of one chain: one per kind in `chain.accountKinds` (Dogecoin has only p2pkh). */
export type Xpubs = Partial<Record<AccountKind, string>>;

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

/** Refuses a kind the chain does not have (e.g. segwit on Dogecoin) instead of deriving an unspendable path. */
function assertKind(chain: Chain, kind: AccountKind): void {
	if (!chain.accountKinds.includes(kind)) throw new Error('keys.kind');
}

function accountPath(chain: Chain, kind: AccountKind): string {
	assertKind(chain, kind);
	return `m/${PURPOSE[kind]}'/${chain.coinType}'/0'`;
}

/** Account-level xpub (version 0x0488B21E on every chain; it never leaves this device) at m/purpose'/coinType'/0'. */
export function accountXpub(chain: Chain, seed: Uint8Array, kind: AccountKind): string {
	return HDKey.fromMasterSeed(seed).derive(accountPath(chain, kind)).publicExtendedKey;
}

/** The account xpubs of every kind the chain has. */
export function accountXpubs(chain: Chain, seed: Uint8Array): Xpubs {
	return Object.fromEntries(chain.accountKinds.map((k) => [k, accountXpub(chain, seed, k)]));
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

/** `branch` is 0 for receive addresses and 1 for change. */
export function deriveOutput(
	chain: Chain,
	xpub: string,
	kind: AccountKind,
	branch: 0 | 1,
	index: number
): { script: Uint8Array; address: string; pubkey: Uint8Array } {
	assertKind(chain, kind);
	const pubkey = HDKey.fromExtendedKey(xpub).derive(`m/${branch}/${index}`).publicKey!;
	let script: Uint8Array;
	if (kind === 'p2pkh') script = p2pkhScript(pubkey);
	else if (kind === 'p2sh-p2wpkh') script = p2shP2wpkhScript(pubkey);
	else if (kind === 'p2wpkh') script = p2wpkhScript(pubkey);
	else script = p2trScript(taprootTweak(pubkey.slice(1)).outputKey);
	return { script, address: encodeAddress(chain, script), pubkey };
}

/** Untweaked private key (for p2tr the tweak is applied at signing time). */
export function derivePrivateKey(chain: Chain, seed: Uint8Array, kind: AccountKind, branch: 0 | 1, index: number): Uint8Array {
	return HDKey.fromMasterSeed(seed).derive(`${accountPath(chain, kind)}/${branch}/${index}`).privateKey!;
}
