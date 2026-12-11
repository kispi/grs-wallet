import { decryptWith, encryptWith, VaultError, type VaultErrorCode } from './vault.internal.js';

export { VaultError };
export type { VaultErrorCode };

export interface KdfParams {
	name: 'scrypt';
	N: 131072;
	r: 8;
	p: 1;
}

/** The only KDF parameters ever written or accepted. */
export const DEFAULT_KDF: KdfParams = { name: 'scrypt', N: 131072, r: 8, p: 1 };

/** All fields are base64. */
export interface VaultRecord {
	version: 1;
	kdf: KdfParams;
	salt: string;
	nonce: string;
	ciphertext: string;
}

export async function encryptMnemonic(mnemonic: string, password: string): Promise<VaultRecord> {
	return (await encryptWith(mnemonic, password, DEFAULT_KDF)) as unknown as VaultRecord;
}

export function decryptMnemonic(record: VaultRecord, password: string): Promise<string> {
	return decryptWith(record, password, DEFAULT_KDF);
}
