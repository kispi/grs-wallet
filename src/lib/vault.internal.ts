// Test-only: parameterised vault core; production code must import ./vault.js instead.
import { scryptAsync } from '@noble/hashes/scrypt.js';

export interface KdfNumbers {
	N: number;
	r: number;
	p: number;
}

export interface RawVaultRecord extends Record<string, unknown> {
	version: 1;
	kdf: KdfNumbers & { name: 'scrypt' };
	salt: string;
	nonce: string;
	ciphertext: string;
}

export type VaultErrorCode = 'vault.wrongPassword' | 'vault.weakPassword' | 'vault.unsupported';

export class VaultError extends Error {
	code: VaultErrorCode;
	constructor(code: VaultErrorCode) {
		super(code);
		this.name = 'VaultError';
		this.code = code;
	}
}

const MIN_PASSWORD_LENGTH = 10;

const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const normalize = (password: string) => password.normalize('NFKC');

async function deriveKey(password: string, salt: Uint8Array, kdf: KdfNumbers): Promise<CryptoKey> {
	const raw = await scryptAsync(enc.encode(normalize(password)), salt, {
		N: kdf.N,
		r: kdf.r,
		p: kdf.p,
		dkLen: 32,
		maxmem: 256 * kdf.N * kdf.r
	});
	try {
		return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
	} finally {
		raw.fill(0);
	}
}

export async function encryptWith(
	mnemonic: string,
	password: string,
	kdf: KdfNumbers
): Promise<RawVaultRecord> {
	if ([...normalize(password)].length < MIN_PASSWORD_LENGTH) throw new VaultError('vault.weakPassword');
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const nonce = crypto.getRandomValues(new Uint8Array(12));
	const key = await deriveKey(password, salt, kdf);
	const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, enc.encode(mnemonic));
	return {
		version: 1,
		kdf: { name: 'scrypt', N: kdf.N, r: kdf.r, p: kdf.p },
		salt: toB64(salt),
		nonce: toB64(nonce),
		ciphertext: toB64(new Uint8Array(ct))
	};
}

/** Accepts only records whose kdf is exactly `expected`; checked before any KDF work. */
export async function decryptWith(
	record: unknown,
	password: string,
	expected: KdfNumbers
): Promise<string> {
	const r = record as Partial<RawVaultRecord> | null;
	const k = r?.kdf;
	if (
		typeof r !== 'object' ||
		r === null ||
		r.version !== 1 ||
		typeof k !== 'object' ||
		k === null ||
		k.name !== 'scrypt' ||
		k.N !== expected.N ||
		k.r !== expected.r ||
		k.p !== expected.p ||
		typeof r.salt !== 'string' ||
		typeof r.nonce !== 'string' ||
		typeof r.ciphertext !== 'string'
	) {
		throw new VaultError('vault.unsupported');
	}
	try {
		const key = await deriveKey(password, fromB64(r.salt), expected);
		const pt = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: fromB64(r.nonce) },
			key,
			fromB64(r.ciphertext)
		);
		return dec.decode(pt);
	} catch {
		// GCM tag failure (wrong key or tampering) and malformed base64 are indistinguishable to the caller.
		throw new VaultError('vault.wrongPassword');
	}
}
