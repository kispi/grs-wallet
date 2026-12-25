import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js';
import { bytesToNumberBE, numberToBytesBE } from '@noble/curves/utils.js';
import { concatBytes } from '@noble/hashes/utils.js';
import { p2pkhScript, p2wpkhScript } from './address.js';
import type { Chain } from '../chains.js';
import { hash160, sha256, taggedHash } from './hash.js';
import { taprootTweak, type AccountKind } from './keys.js';
import { serializeTx, TxError, type Tx, type TxOut } from './tx.js';

export type Prevout = TxOut;

const SIGHASH_ALL = 1;

const u32le = (n: number): Uint8Array => {
	const b = new Uint8Array(4);
	new DataView(b.buffer).setUint32(0, n >>> 0, true);
	return b;
};
const u64le = (v: bigint): Uint8Array => {
	const b = new Uint8Array(8);
	new DataView(b.buffer).setBigUint64(0, v, true);
	return b;
};
const hexToBytes = (h: string): Uint8Array => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const varint = (n: number): Uint8Array => {
	if (n < 0xfd) return Uint8Array.of(n);
	if (n <= 0xffff) return Uint8Array.of(0xfd, n & 0xff, n >>> 8);
	return Uint8Array.of(0xfe, n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, n >>> 24);
};
const varBytes = (b: Uint8Array): Uint8Array => concatBytes(varint(b.length), b);
const outpoint = (i: Tx['ins'][number]): Uint8Array => concatBytes(hexToBytes(i.txid).reverse(), u32le(i.vout));
const serializeOut = (o: TxOut): Uint8Array => concatBytes(u64le(o.value), varBytes(o.script));

function assertIndex(tx: Tx, index: number): void {
	if (!Number.isInteger(index) || index < 0 || index >= tx.ins.length) throw new TxError('input index out of range');
}

/** Legacy SIGHASH_ALL digest: `chain.txHash`, a single SHA-256 on Groestlcoin and a double one elsewhere. */
export function sighashLegacy(chain: Chain, tx: Tx, index: number, scriptCode: Uint8Array): Uint8Array {
	assertIndex(tx, index);
	const copy: Tx = {
		...tx,
		ins: tx.ins.map((i, n) => ({ ...i, scriptSig: n === index ? scriptCode : new Uint8Array(0), witness: [] }))
	};
	return chain.txHash(concatBytes(serializeTx(copy, false), u32le(SIGHASH_ALL)));
}

/** BIP143 SIGHASH_ALL digest; the final hash and the three inner ones are all `chain.txHash`. */
export function sighashWitnessV0(chain: Chain, tx: Tx, index: number, scriptCode: Uint8Array, value: bigint): Uint8Array {
	assertIndex(tx, index);
	const input = tx.ins[index];
	return chain.txHash(
		concatBytes(
			u32le(tx.version),
			chain.txHash(concatBytes(...tx.ins.map(outpoint))),
			chain.txHash(concatBytes(...tx.ins.map((i) => u32le(i.sequence)))),
			outpoint(input),
			varBytes(scriptCode),
			u64le(value),
			u32le(input.sequence),
			chain.txHash(concatBytes(...tx.outs.map(serializeOut))),
			u32le(tx.locktime),
			u32le(SIGHASH_ALL)
		)
	);
}

/** BIP341 key-path digest, SIGHASH_DEFAULT, no annex. Single SHA-256 inside and the same tagged hash on every chain. */
export function sighashTaproot(tx: Tx, index: number, prevouts: Prevout[]): Uint8Array {
	assertIndex(tx, index);
	if (prevouts.length !== tx.ins.length) throw new TxError('prevouts must cover every input');
	const msg = concatBytes(
		Uint8Array.of(0x00), // SIGHASH_DEFAULT
		u32le(tx.version),
		u32le(tx.locktime),
		sha256(concatBytes(...tx.ins.map(outpoint))),
		sha256(concatBytes(...prevouts.map((p) => u64le(p.value)))),
		sha256(concatBytes(...prevouts.map((p) => varBytes(p.script)))),
		sha256(concatBytes(...tx.ins.map((i) => u32le(i.sequence)))),
		sha256(concatBytes(...tx.outs.map(serializeOut))),
		Uint8Array.of(0x00), // spend_type: key path, no annex
		u32le(index)
	);
	return taggedHash('TapSighash', Uint8Array.of(0x00) /* epoch */, msg);
}

const push = (data: Uint8Array): Uint8Array => {
	if (data.length > 75) throw new TxError('push too large');
	return concatBytes(Uint8Array.of(data.length), data);
};

export function ecdsaSign(hash: Uint8Array, privateKey: Uint8Array): Uint8Array {
	const der = secp256k1.sign(hash, privateKey, { prehash: false, lowS: true, format: 'der' });
	return concatBytes(der, Uint8Array.of(SIGHASH_ALL));
}

/** BIP143 scriptCode of a p2wpkh program, which is the p2pkh script of the same key hash. */
const wpkhScriptCode = (pubkey: Uint8Array): Uint8Array => p2pkhScript(pubkey);

/** Fills `scriptSig` and `witness` of `tx.ins[index]`. `privateKey` is the untweaked key (see derivePrivateKey). */
export function signInput(
	chain: Chain,
	tx: Tx,
	index: number,
	kind: AccountKind,
	privateKey: Uint8Array,
	prevouts: Prevout[]
): void {
	assertIndex(tx, index);
	if (!chain.accountKinds.includes(kind)) throw new TxError('input kind does not exist on this chain');
	const prevout = prevouts[index];
	if (!prevout) throw new TxError('missing prevout');
	const input = tx.ins[index];
	const pubkey = secp256k1.getPublicKey(privateKey, true);

	if (kind === 'p2pkh') {
		const sig = ecdsaSign(sighashLegacy(chain, tx, index, prevout.script), privateKey);
		input.scriptSig = concatBytes(push(sig), push(pubkey));
		input.witness = [];
	} else if (kind === 'p2wpkh') {
		const sig = ecdsaSign(sighashWitnessV0(chain, tx, index, wpkhScriptCode(pubkey), prevout.value), privateKey);
		input.scriptSig = new Uint8Array(0);
		input.witness = [sig, pubkey];
	} else if (kind === 'p2sh-p2wpkh') {
		const sig = ecdsaSign(sighashWitnessV0(chain, tx, index, wpkhScriptCode(pubkey), prevout.value), privateKey);
		input.scriptSig = push(p2wpkhScript(pubkey));
		input.witness = [sig, pubkey];
	} else {
		// BIP86: negate the secret when the internal key has odd y, then add the tweak.
		const n = secp256k1.Point.Fn.ORDER;
		const d = bytesToNumberBE(privateKey);
		const odd = secp256k1.getPublicKey(privateKey, true)[0] === 0x03;
		const { tweak } = taprootTweak(pubkey.slice(1));
		const tweaked = ((odd ? n - d : d) + bytesToNumberBE(tweak)) % n;
		input.scriptSig = new Uint8Array(0);
		input.witness = [schnorr.sign(sighashTaproot(tx, index, prevouts), numberToBytesBE(tweaked, 32))];
	}
}

const eq = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Reads exactly one direct push (opcode 1..75) at `pos`; returns null if the script is not that shape. */
function readPush(script: Uint8Array, pos: number): { data: Uint8Array; next: number } | null {
	const len = script[pos];
	if (len === undefined || len < 1 || len > 75 || pos + 1 + len > script.length) return null;
	return { data: script.slice(pos + 1, pos + 1 + len), next: pos + 1 + len };
}

function checkEcdsa(sigWithType: Uint8Array, hash: Uint8Array, pubkey: Uint8Array): boolean {
	if (sigWithType.length < 2 || sigWithType[sigWithType.length - 1] !== SIGHASH_ALL) return false;
	try {
		return secp256k1.verify(sigWithType.slice(0, -1), hash, pubkey, { prehash: false, lowS: true, format: 'der' });
	} catch {
		return false;
	}
}

/** Checks one input against its prevout script. Returns false for any malformed or non-matching spend. */
export function verifyInput(chain: Chain, tx: Tx, index: number, prevouts: Prevout[]): boolean {
	assertIndex(tx, index);
	const prevout = prevouts[index];
	if (!prevout) return false;
	const { script, value } = prevout;
	const input = tx.ins[index];
	const isP2pkh = script.length === 25 && script[0] === 0x76 && script[1] === 0xa9 && script[23] === 0x88;
	const isP2sh = script.length === 23 && script[0] === 0xa9 && script[1] === 0x14 && script[22] === 0x87;
	const isP2wpkh = script.length === 22 && script[0] === 0x00 && script[1] === 0x14;
	const isP2tr = script.length === 34 && script[0] === 0x51 && script[1] === 0x20;

	try {
		if (isP2pkh) {
			const s = readPush(input.scriptSig, 0);
			const k = s && readPush(input.scriptSig, s.next);
			if (!s || !k || k.next !== input.scriptSig.length || input.witness.length) return false;
			if (!eq(hash160(k.data), script.slice(3, 23))) return false;
			return checkEcdsa(s.data, sighashLegacy(chain, tx, index, script), k.data);
		}
		// Without segwit, a witness-shaped output is not something a signature can be checked against.
		if (chain.hrp === null) return false;
		if (isP2wpkh || isP2sh) {
			let program = script;
			if (isP2sh) {
				const r = readPush(input.scriptSig, 0);
				if (!r || r.next !== input.scriptSig.length) return false;
				if (!eq(hash160(r.data), script.slice(2, 22))) return false;
				program = r.data;
				if (!(program.length === 22 && program[0] === 0x00 && program[1] === 0x14)) return false;
			} else if (input.scriptSig.length) return false;
			if (input.witness.length !== 2) return false;
			const [sig, pubkey] = input.witness;
			if (!eq(hash160(pubkey), program.slice(2))) return false;
			return checkEcdsa(sig, sighashWitnessV0(chain, tx, index, wpkhScriptCode(pubkey), value), pubkey);
		}
		if (isP2tr) {
			if (input.scriptSig.length || input.witness.length !== 1 || input.witness[0].length !== 64) return false;
			return schnorr.verify(input.witness[0], sighashTaproot(tx, index, prevouts), script.slice(2));
		}
	} catch {
		return false;
	}
	return false;
}
