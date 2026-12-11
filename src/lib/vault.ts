import { scryptAsync } from '@noble/hashes/scrypt.js';

export interface KdfParams {
	name: 'scrypt';
	N: number;
	r: number;
	p: number;
}

/** Spec values; the only parameters production code should use. */
export const DEFAULT_KDF: KdfParams = { name: 'scrypt', N: 131072, r: 8, p: 1 };

/** All fields are base64. */
export interface VaultRecord {
	version: 1;
	kdf: KdfParams;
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
// Upper bound on N accepted when decrypting, so a tampered record cannot demand unbounded memory.
const MAX_N = 2 ** 20;

const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function normalize(password: string): string {
	return password.normalize('NFKC');
}

async function deriveKey(password: string, salt: Uint8Array, kdf: KdfParams): Promise<CryptoKey> {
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

/** `kdf` is injectable for tests; production callers use the default. */
export async function encryptMnemonic(
	mnemonic: string,
	password: string,
	kdf: Omit<KdfParams, 'name'> = DEFAULT_KDF
): Promise<VaultRecord> {
	if ([...normalize(password)].length < MIN_PASSWORD_LENGTH) throw new VaultError('vault.weakPassword');
	const params: KdfParams = { name: 'scrypt', N: kdf.N, r: kdf.r, p: kdf.p };
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const nonce = crypto.getRandomValues(new Uint8Array(12));
	const key = await deriveKey(password, salt, params);
	const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, enc.encode(mnemonic));
	return {
		version: 1,
		kdf: params,
		salt: toB64(salt),
		nonce: toB64(nonce),
		ciphertext: toB64(new Uint8Array(ct))
	};
}

export async function decryptMnemonic(record: VaultRecord, password: string): Promise<string> {
	const { kdf } = record;
	if (
		(record.version as number) !== 1 ||
		kdf?.name !== 'scrypt' ||
		!Number.isInteger(kdf.N) ||
		kdf.N < 2 ||
		kdf.N > MAX_N ||
		(kdf.N & (kdf.N - 1)) !== 0 ||
		!Number.isInteger(kdf.r) ||
		kdf.r < 1 ||
		!Number.isInteger(kdf.p) ||
		kdf.p < 1
	) {
		throw new VaultError('vault.unsupported');
	}
	try {
		const key = await deriveKey(password, fromB64(record.salt), kdf);
		const pt = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: fromB64(record.nonce) },
			key,
			fromB64(record.ciphertext)
		);
		return dec.decode(pt);
	} catch {
		// GCM tag failure (wrong key or tampering) and malformed base64 are indistinguishable to the caller.
		throw new VaultError('vault.wrongPassword');
	}
}
