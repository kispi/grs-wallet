import { base58, bech32, bech32m } from '@scure/base';
import { groestlChecksum, hash160 } from './hash.js';
import { GRS } from './params.js';

export type ScriptType = 'p2pkh' | 'p2sh' | 'p2wpkh' | 'p2wsh' | 'p2tr';

export type AddressErrorCode =
	| 'address.invalid'
	| 'address.checksum'
	| 'address.network'
	| 'address.witnessVersion'
	/** A valid p2tr address that this wallet does not send to (see TAPROOT_SEND). */
	| 'address.taprootSend';

export class AddressError extends Error {
	code: AddressErrorCode;
	constructor(code: AddressErrorCode) {
		super(code);
		this.name = 'AddressError';
		this.code = code;
	}
}

const OP_0 = 0x00;
const OP_1 = 0x51;
const OP_DUP = 0x76;
const OP_HASH160 = 0xa9;
const OP_EQUALVERIFY = 0x88;
const OP_EQUAL = 0x87;
const OP_CHECKSIG = 0xac;

const bytes = (...b: number[]) => Uint8Array.from(b);
const cat = (...parts: Uint8Array[]) => {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
};

function assertCompressed(pubkey: Uint8Array): void {
	if (pubkey.length !== 33) throw new AddressError('address.invalid');
}

export function p2pkhScript(pubkey: Uint8Array): Uint8Array {
	assertCompressed(pubkey);
	return cat(bytes(OP_DUP, OP_HASH160, 20), hash160(pubkey), bytes(OP_EQUALVERIFY, OP_CHECKSIG));
}

export function p2wpkhScript(pubkey: Uint8Array): Uint8Array {
	assertCompressed(pubkey);
	return cat(bytes(OP_0, 20), hash160(pubkey));
}

/** P2SH wrapping the v0 witness program of the pubkey. */
export function p2shP2wpkhScript(pubkey: Uint8Array): Uint8Array {
	assertCompressed(pubkey);
	return cat(bytes(OP_HASH160, 20), hash160(p2wpkhScript(pubkey)), bytes(OP_EQUAL));
}

export function p2trScript(outputKeyXOnly: Uint8Array): Uint8Array {
	if (outputKeyXOnly.length !== 32) throw new AddressError('address.invalid');
	return cat(bytes(OP_1, 32), outputKeyXOnly);
}

function checkSum(payload: Uint8Array): Uint8Array {
	return cat(payload, groestlChecksum(payload));
}

function equal(a: Uint8Array, b: Uint8Array): boolean {
	return a.length === b.length && a.every((v, i) => v === b[i]);
}

function classify(script: Uint8Array): { type: ScriptType; version?: number; program: Uint8Array } {
	const s = script;
	if (
		s.length === 25 &&
		s[0] === OP_DUP &&
		s[1] === OP_HASH160 &&
		s[2] === 20 &&
		s[23] === OP_EQUALVERIFY &&
		s[24] === OP_CHECKSIG
	)
		return { type: 'p2pkh', program: s.slice(3, 23) };
	if (s.length === 23 && s[0] === OP_HASH160 && s[1] === 20 && s[22] === OP_EQUAL)
		return { type: 'p2sh', program: s.slice(2, 22) };
	if (s.length === 22 && s[0] === OP_0 && s[1] === 20)
		return { type: 'p2wpkh', version: 0, program: s.slice(2) };
	if (s.length === 34 && s[0] === OP_0 && s[1] === 32)
		return { type: 'p2wsh', version: 0, program: s.slice(2) };
	if (s.length === 34 && s[0] === OP_1 && s[1] === 32)
		return { type: 'p2tr', version: 1, program: s.slice(2) };
	throw new AddressError('address.invalid');
}

export function encodeAddress(script: Uint8Array): string {
	const { type, version, program } = classify(script);
	if (type === 'p2pkh') return base58.encode(checkSum(cat(bytes(GRS.p2pkh), program)));
	if (type === 'p2sh') return base58.encode(checkSum(cat(bytes(GRS.p2sh), program)));
	const words = [version!, ...bech32.toWords(program)];
	return (version === 0 ? bech32 : bech32m).encode(GRS.hrp, words);
}

// Letters, then the separator, then a data part: the shape of any bech32 string.
const BECH32_SHAPE = /^[a-z]{2,5}1[a-z0-9]{6,}$/i;

// Base58 addresses (F..., 3..., 1...) are mixed-case and can accidentally fit the shape,
// so a mixed-case string is only treated as bech32 when it claims our own prefix
// (to report it as invalid rather than as a bad base58 checksum).
function looksBech32(text: string): boolean {
	if (!BECH32_SHAPE.test(text)) return false;
	const singleCase = text === text.toLowerCase() || text === text.toUpperCase();
	return singleCase || text.toLowerCase().startsWith(`${GRS.hrp}1`);
}

function decodeBech32(text: string): { type: ScriptType; script: Uint8Array } {
	// Mixed case is invalid (BIP173); all upper is fine.
	if (text !== text.toLowerCase() && text !== text.toUpperCase())
		throw new AddressError('address.invalid');
	const lower = text.toLowerCase();
	const hrp = lower.slice(0, lower.lastIndexOf('1'));
	if (hrp !== GRS.hrp) throw new AddressError('address.network');

	let words: number[] | undefined;
	let encoding: 'bech32' | 'bech32m' | undefined;
	for (const [name, codec] of [
		['bech32', bech32],
		['bech32m', bech32m]
	] as const) {
		try {
			words = codec.decode(lower as `${string}1${string}`, 90).words;
			encoding = name;
			break;
		} catch {
			// try the other checksum variant
		}
	}
	if (!words || !encoding || words.length < 1) throw new AddressError('address.checksum');

	const version = words[0];
	if (version > 1) {
		// Unsupported version, but only report it for a well-formed (bech32m) address.
		throw new AddressError(encoding === 'bech32m' ? 'address.witnessVersion' : 'address.checksum');
	}
	// v0 must use bech32, v1 must use bech32m.
	if ((version === 0) !== (encoding === 'bech32')) throw new AddressError('address.checksum');

	let program: Uint8Array;
	try {
		program = Uint8Array.from(bech32.fromWords(words.slice(1)));
	} catch {
		throw new AddressError('address.invalid');
	}
	if (version === 0 && program.length === 20) return { type: 'p2wpkh', script: cat(bytes(OP_0, 20), program) };
	if (version === 0 && program.length === 32) return { type: 'p2wsh', script: cat(bytes(OP_0, 32), program) };
	if (version === 1 && program.length === 32) return { type: 'p2tr', script: cat(bytes(OP_1, 32), program) };
	throw new AddressError('address.invalid');
}

function decodeBase58(text: string): { type: ScriptType; script: Uint8Array } {
	let raw: Uint8Array;
	try {
		raw = base58.decode(text);
	} catch {
		throw new AddressError('address.invalid');
	}
	if (raw.length < 5) throw new AddressError('address.invalid');
	const payload = raw.slice(0, -4);
	if (!equal(raw.slice(-4), groestlChecksum(payload))) throw new AddressError('address.checksum');
	if (payload.length !== 21) throw new AddressError('address.invalid');
	const hash = payload.slice(1);
	if (payload[0] === GRS.p2pkh) return { type: 'p2pkh', script: cat(bytes(OP_DUP, OP_HASH160, 20), hash, bytes(OP_EQUALVERIFY, OP_CHECKSIG)) };
	if (payload[0] === GRS.p2sh) return { type: 'p2sh', script: cat(bytes(OP_HASH160, 20), hash, bytes(OP_EQUAL)) };
	throw new AddressError('address.network');
}

export function decodeAddress(input: string): { type: ScriptType; script: Uint8Array } {
	const text = input.trim();
	if (!text) throw new AddressError('address.invalid');
	return looksBech32(text) ? decodeBech32(text) : decodeBase58(text);
}
