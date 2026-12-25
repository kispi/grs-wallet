import { CHAINS } from '../chains.js';
import { readFileSync } from 'node:fs';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { initEccLib, Transaction } from 'groestlcoinjs-lib';
import * as ecc from 'tiny-secp256k1';
import { describe, expect, it } from 'vitest';
import {
	deriveOutput as deriveOutputOn,
	derivePrivateKey as derivePrivateKeyOn,
	mnemonicToSeed,
	accountXpub as accountXpubOn,
	ACCOUNT_KINDS,
	type AccountKind
} from './keys.js';
import { p2wpkhScript } from './address.js';
import {
	ecdsaSign,
	sighashLegacy as sighashLegacyOn,
	sighashTaproot,
	sighashWitnessV0 as sighashWitnessV0On,
	signInput as signInputOn,
	verifyInput as verifyInputOn,
	type Prevout
} from './sign.js';
import { parseTx as parseTxOn, serializeTx, txid as txidOn, type Tx } from './tx.js';

const GRS = CHAINS.grs;
const accountXpub = (seed: Uint8Array, kind: AccountKind) => accountXpubOn(GRS, seed, kind);
const deriveOutput = (xpub: string | undefined, kind: AccountKind, branch: 0 | 1, index: number) =>
	deriveOutputOn(GRS, xpub!, kind, branch, index);
const derivePrivateKey = (seed: Uint8Array, kind: AccountKind, branch: 0 | 1, index: number) =>
	derivePrivateKeyOn(GRS, seed, kind, branch, index);
const parseTx = (raw: Uint8Array) => parseTxOn(GRS, raw);
const txid = (tx: Tx) => txidOn(GRS, tx);
const sighashLegacy = (tx: Tx, i: number, code: Uint8Array) => sighashLegacyOn(GRS, tx, i, code);
const sighashWitnessV0 = (tx: Tx, i: number, code: Uint8Array, value: bigint) => sighashWitnessV0On(GRS, tx, i, code, value);
const signInput = (tx: Tx, i: number, kind: AccountKind, key: Uint8Array, prevouts: Prevout[]) =>
	signInputOn(GRS, tx, i, kind, key, prevouts);
const verifyInput = (tx: Tx, i: number, prevouts: Prevout[]) => verifyInputOn(GRS, tx, i, prevouts);

initEccLib(ecc);
const pkHash = (pub: Uint8Array): Uint8Array => ripemd160(sha256(pub));

const hex = (h: string): Uint8Array => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

interface FixtureTx {
	raw: string;
	inputIndex: number;
	prevouts: { value: string; script: string }[];
}
const fixtures = JSON.parse(readFileSync(new URL('../../../tests/fixtures/mainnet.json', import.meta.url), 'utf8'))
	.txs as Record<string, FixtureTx>;
const loadPrevouts = (f: FixtureTx): Prevout[] =>
	f.prevouts.map((p) => ({ value: BigInt(p.value), script: hex(p.script) }));

describe('mainnet fixtures', () => {
	for (const kind of ['p2pkh', 'p2wpkh', 'p2sh-p2wpkh']) {
		it(`${kind}: on-chain signature verifies`, () => {
			const f = fixtures[kind];
			expect(verifyInput(parseTx(hex(f.raw)), f.inputIndex, loadPrevouts(f))).toBe(true);
		});
	}

	for (const kind of ['p2wpkh', 'p2sh-p2wpkh']) {
		it(`${kind}: wrong prevout value fails`, () => {
			const f = fixtures[kind];
			const prevouts = loadPrevouts(f);
			prevouts[f.inputIndex] = { ...prevouts[f.inputIndex], value: prevouts[f.inputIndex].value + 1n };
			expect(verifyInput(parseTx(hex(f.raw)), f.inputIndex, prevouts)).toBe(false);
		});
	}

	it('p2pkh: tampered output fails', () => {
		const f = fixtures.p2pkh;
		const tx = parseTx(hex(f.raw));
		tx.outs[0].value += 1n;
		expect(verifyInput(tx, f.inputIndex, loadPrevouts(f))).toBe(false);
	});
});

describe('sign / verify round trip', () => {
	const VECTOR = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
	const seed = mnemonicToSeed(VECTOR);
	const kinds: AccountKind[] = ['p2wpkh', 'p2tr', 'p2sh-p2wpkh', 'p2pkh'];
	it('covers every account kind', () => expect(new Set(kinds)).toEqual(new Set(ACCOUNT_KINDS)));

	const keys = kinds.map((kind) => ({
		kind,
		priv: derivePrivateKey(seed, kind, 0, 0),
		script: deriveOutput(accountXpub(seed, kind), kind, 0, 0).script
	}));
	const prevouts: Prevout[] = keys.map((k, i) => ({ value: 100_000n * BigInt(i + 1) + 12_345n, script: k.script }));

	const build = (): Tx => ({
		version: 2,
		locktime: 0,
		ins: keys.map((_, i) => ({
			txid: (i + 1).toString(16).padStart(2, '0').repeat(32),
			vout: i,
			sequence: 0xfffffffe,
			scriptSig: new Uint8Array(0),
			witness: []
		})),
		outs: [
			{ value: 150_000n, script: p2wpkhScript(secp(1)) },
			{ value: 70_000n, script: p2wpkhScript(secp(2)) }
		]
	});
	function secp(n: number): Uint8Array {
		// Any valid compressed pubkey works as a destination; derive from ecc to stay independent of our code.
		const sk = new Uint8Array(32);
		sk[31] = n;
		return new Uint8Array(ecc.pointFromScalar(sk, true)!);
	}

	const signAll = (tx: Tx) => keys.forEach((k, i) => signInput(tx, i, k.kind, k.priv, prevouts));

	it('every input verifies and groestlcoinjs-lib parses the serialization', () => {
		const tx = build();
		signAll(tx);
		tx.ins.forEach((_, i) => expect(verifyInput(tx, i, prevouts)).toBe(true));
		const oracle = Transaction.fromHex(toHex(serializeTx(tx)));
		expect(oracle.ins).toHaveLength(4);
		expect(oracle.outs).toHaveLength(2);
		expect(oracle.getId()).toBe(txid(tx));
	});

	it('sighashes match groestlcoinjs-lib', () => {
		const tx = build();
		signAll(tx);
		const oracle = Transaction.fromHex(toHex(serializeTx(tx)));
		const scripts = prevouts.map((p) => Buffer.from(p.script));
		const values = prevouts.map((p) => Number(p.value));
		const pk = (i: number) => ecc.pointFromScalar(keys[i].priv, true)!;
		const p2pkhCode = (i: number) => {
			const h = Buffer.from(hex('76a914')).toString('hex') + Buffer.from(pkHash(pk(i))).toString('hex') + '88ac';
			return Buffer.from(h, 'hex');
		};

		// legacy (index 3)
		expect(toHex(sighashLegacy(tx, 3, prevouts[3].script))).toBe(
			oracle.hashForSignature(3, scripts[3], Transaction.SIGHASH_ALL).toString('hex')
		);
		// BIP143 (index 0 p2wpkh, index 2 p2sh-p2wpkh)
		for (const i of [0, 2]) {
			expect(toHex(sighashWitnessV0(tx, i, hex(p2pkhCode(i).toString('hex')), prevouts[i].value))).toBe(
				oracle.hashForWitnessV0(i, p2pkhCode(i), values[i], Transaction.SIGHASH_ALL).toString('hex')
			);
		}
		// BIP341 (index 1)
		expect(toHex(sighashTaproot(tx, 1, prevouts))).toBe(
			oracle.hashForWitnessV1(1, scripts, values, Transaction.SIGHASH_DEFAULT).toString('hex')
		);
	});

	it('signatures are low-S DER with the SIGHASH_ALL byte (ecdsa) or 64 bytes (schnorr)', () => {
		const tx = build();
		signAll(tx);
		expect(tx.ins[1].witness[0]).toHaveLength(64);
		const halfN = secp256k1.Point.Fn.ORDER >> 1n;
		for (const sig of [tx.ins[0].witness[0], tx.ins[2].witness[0]]) {
			expect(sig[sig.length - 1]).toBe(1);
			expect(sig[0]).toBe(0x30);
			expect(sig[1]).toBe(sig.length - 3); // DER length excludes the header and the sighash byte
			expect(sig[2]).toBe(0x02);
			const rLen = sig[3];
			expect(rLen).toBeGreaterThanOrEqual(1);
			expect(rLen).toBeLessThanOrEqual(33);
			expect(sig[4 + rLen]).toBe(0x02);
			const sLen = sig[5 + rLen];
			expect(sLen).toBeGreaterThanOrEqual(1);
			expect(sLen).toBeLessThanOrEqual(33);
			expect(6 + rLen + sLen).toBe(sig.length - 1);
			const s = BigInt('0x' + toHex(sig.slice(6 + rLen, 6 + rLen + sLen)));
			expect(s).toBeGreaterThan(0n);
			expect(s <= halfN).toBe(true);
		}
	});

	it('taproot signing works for both parities of the internal key', () => {
		const parities = new Set<number>();
		for (let idx = 0; idx < 16; idx++) {
			const priv = derivePrivateKey(seed, 'p2tr', 0, idx);
			parities.add(secp256k1.getPublicKey(priv, true)[0]);
			const script = deriveOutput(accountXpub(seed, 'p2tr'), 'p2tr', 0, idx).script;
			const prev: Prevout[] = [{ value: 50_000n, script }];
			const tx: Tx = {
				version: 2,
				locktime: 0,
				ins: [{ txid: 'aa'.repeat(32), vout: 0, sequence: 0xffffffff, scriptSig: new Uint8Array(0), witness: [] }],
				outs: [{ value: 40_000n, script: p2wpkhScript(secp(1)) }]
			};
			signInput(tx, 0, 'p2tr', priv, prev);
			expect(verifyInput(tx, 0, prev)).toBe(true);
		}
		expect(parities).toEqual(new Set([2, 3]));
	});

	it('taproot commits to the other inputs prevouts', () => {
		const tx = build();
		signAll(tx);
		const value = prevouts.map((x, n) => (n === 0 ? { ...x, value: x.value + 1n } : x));
		const script = prevouts.map((x, n) => (n === 3 ? { ...x, script: p2wpkhScript(secp(5)) } : x));
		expect(verifyInput(tx, 1, value)).toBe(false);
		expect(verifyInput(tx, 1, script)).toBe(false);
	});

	it('an input signed with another key does not verify', () => {
		const tx = build();
		signAll(tx);
		const wrong = derivePrivateKey(seed, 'p2wpkh', 0, 1);
		keys.forEach((k, i) => {
			const bad = build();
			signAll(bad);
			signInput(bad, i, k.kind, wrong, prevouts);
			expect(verifyInput(bad, i, prevouts)).toBe(false);
		});
	});

	it('taproot and segwit signatures commit to prevout values', () => {
		const tx = build();
		signAll(tx);
		for (const i of [0, 1, 2]) {
			const p = prevouts.map((x, n) => (n === i ? { ...x, value: x.value + 1n } : x));
			expect(verifyInput(tx, i, p)).toBe(false);
		}
	});
});

describe('ECDSA signature size', () => {
	const priv = derivePrivateKey(mnemonicToSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'), 'p2wpkh', 0, 0);
	const hashes = Array.from({ length: 300 }, (_, i) => sha256(Uint8Array.of(i, i >> 8)));

	// coinselect's INPUT_VSIZE assumes a 72-byte signature (DER + sighash byte). Low-S keeps S at 32 bytes, so only
	// R can reach 33 bytes, which makes 72 the worst case; a 73-byte signature would make the vsize estimate too low.
	it('never exceeds 72 bytes including the sighash byte, and the high-R worst case occurs', () => {
		const pub = secp256k1.getPublicKey(priv, true);
		const sizes = new Set<number>();
		for (const h of hashes) {
			const sig = ecdsaSign(h, priv);
			sizes.add(sig.length);
			expect(secp256k1.verify(sig.slice(0, -1), h, pub, { prehash: false, lowS: true, format: 'der' })).toBe(true);
		}
		expect(Math.max(...sizes)).toBe(72);
		expect(Math.min(...sizes)).toBeGreaterThanOrEqual(68);
	});
});
