import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { groestl256 } from 'hashes-grs/groestl256';
import { groestl512 } from 'hashes-grs/groestl512';

export function sha256(d: Uint8Array): Uint8Array {
	return nobleSha256(d);
}

/** sha256(sha256(d)): txids, sighashes and checksums on Bitcoin, Litecoin and Dogecoin. */
export function doubleSha256(d: Uint8Array): Uint8Array {
	return nobleSha256(nobleSha256(d));
}

/** Base58check checksum of Bitcoin, Litecoin and Dogecoin. */
export function doubleSha256Checksum(payload: Uint8Array): Uint8Array {
	return doubleSha256(payload).slice(0, 4);
}

const reversedHex = (hash: Uint8Array): string => {
	let s = '';
	for (const b of hash.slice().reverse()) s += b.toString(16).padStart(2, '0');
	return s;
};

/** Block hash of an 80-byte header on Bitcoin, Litecoin and Dogecoin (their proof-of-work hash is something else). */
export function doubleSha256BlockHash(header: Uint8Array): string {
	return reversedHex(doubleSha256(header));
}

/** ripemd160(sha256(d)) */
export function hash160(d: Uint8Array): Uint8Array {
	return ripemd160(nobleSha256(d));
}

/** Base58check checksum: first 4 bytes of groestl256(groestl512(payload)). */
export function groestlChecksum(payload: Uint8Array): Uint8Array {
	return groestl256(groestl512(payload)).slice(0, 4);
}

/** Groestlcoin block hash of an 80-byte header: groestl256(groestl512(header)), shown byte-reversed like a txid. */
export function blockHash(header: Uint8Array): string {
	return reversedHex(groestl256(groestl512(header)));
}

/** BIP340 tagged hash: sha256(sha256(tag) || sha256(tag) || msgs...). */
export function taggedHash(tag: string, ...msgs: Uint8Array[]): Uint8Array {
	const t = nobleSha256(utf8ToBytes(tag));
	return nobleSha256(concatBytes(t, t, ...msgs));
}
