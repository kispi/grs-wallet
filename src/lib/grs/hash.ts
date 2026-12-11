import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { groestl256 } from 'hashes-grs/groestl256';
import { groestl512 } from 'hashes-grs/groestl512';

export function sha256(d: Uint8Array): Uint8Array {
	return nobleSha256(d);
}

/** ripemd160(sha256(d)) */
export function hash160(d: Uint8Array): Uint8Array {
	return ripemd160(nobleSha256(d));
}

/** Base58check checksum: first 4 bytes of groestl256(groestl512(payload)). */
export function groestlChecksum(payload: Uint8Array): Uint8Array {
	return groestl256(groestl512(payload)).slice(0, 4);
}

/** Block hash of an 80-byte header: groestl256(groestl512(header)), shown byte-reversed like a txid. */
export function blockHash(header: Uint8Array): string {
	let s = '';
	for (const b of groestl256(groestl512(header)).reverse()) s += b.toString(16).padStart(2, '0');
	return s;
}

/** BIP340 tagged hash: sha256(sha256(tag) || sha256(tag) || msgs...). */
export function taggedHash(tag: string, ...msgs: Uint8Array[]): Uint8Array {
	const t = nobleSha256(utf8ToBytes(tag));
	return nobleSha256(concatBytes(t, t, ...msgs));
}
