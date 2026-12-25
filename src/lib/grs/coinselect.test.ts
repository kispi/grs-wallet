import { CHAINS } from '../chains.js';
import { describe, expect, it } from 'vitest';
import { SendError, selectCoins as selectCoinsOn, type Utxo } from './coinselect.js';
import {
	ACCOUNT_KINDS,
	accountXpub as accountXpubOn,
	deriveOutput as deriveOutputOn,
	derivePrivateKey as derivePrivateKeyOn,
	mnemonicToSeed,
	type AccountKind
} from './keys.js';
import { signInput as signInputOn } from './sign.js';
import { vsize, type Tx } from './tx.js';

const GRS = CHAINS.grs;
const accountXpub = (seed: Uint8Array, kind: AccountKind) => accountXpubOn(GRS, seed, kind);
const deriveOutput = (xpub: string | undefined, kind: AccountKind, branch: 0 | 1, index: number) =>
	deriveOutputOn(GRS, xpub!, kind, branch, index);
const derivePrivateKey = (seed: Uint8Array, kind: AccountKind, branch: 0 | 1, index: number) =>
	derivePrivateKeyOn(GRS, seed, kind, branch, index);
const DUST = GRS.dust;
const selectCoins = (args: Omit<Parameters<typeof selectCoinsOn>[0], 'chain'>) => selectCoinsOn({ chain: GRS, ...args });
const signInput = (tx: Tx, i: number, kind: AccountKind, key: Uint8Array, prevouts: Parameters<typeof signInputOn>[5]) =>
	signInputOn(GRS, tx, i, kind, key, prevouts);

const seed = mnemonicToSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
const out = (kind: AccountKind, index: number) => deriveOutput(accountXpub(seed, kind), kind, 0, index);

const dest = out('p2wpkh', 1).script;
const change = out('p2wpkh', 2).script;

let n = 0;
const utxo = (value: bigint, kind: AccountKind = 'p2wpkh', index = 0): Utxo => ({
	txid: (n++).toString(16).padStart(64, '0'),
	vout: 0,
	value,
	script: out(kind, index).script,
	kind,
	chain: 0,
	index,
	height: 100
});

const run = (utxos: Utxo[], amount: bigint | 'max', feeRate = 1) =>
	selectCoins({ utxos, destination: dest, amount, feeRate, changeScript: change });

const code = (fn: () => unknown) => {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(SendError);
		return (e as SendError).code;
	}
	throw new Error('did not throw');
};

describe('selectCoins', () => {
	it('prices one p2wpkh input and two p2wpkh outputs at 11+68+31+31 = 141 vbytes', () => {
		const r = run([utxo(1_000_000n)], 500_000n);
		expect(r.fee).toBe(141n);
		expect(r.inputs).toHaveLength(1);
		expect(r.outputs).toEqual([
			{ value: 500_000n, script: dest },
			{ value: 1_000_000n - 500_000n - 141n, script: change }
		]);
	});

	it('scales the fee with the rate and rounds up', () => {
		expect(run([utxo(1_000_000n)], 500_000n, 2).fee).toBe(282n);
		expect(run([utxo(1_000_000n)], 500_000n, 1.5).fee).toBe(212n); // ceil(211.5)
	});

	it('computes the fee with integer math, not float', () => {
		const r = run([utxo(1_000_000n)], 'max', 1.1); // 11 + 68 + 31 = 110 vB
		expect(r.fee).toBe(121n);
		const r2 = run([utxo(1_000_000n)], 500_000n, 1.1); // 141 vB * 1.1 = 155.1 -> 156
		expect(r2.fee).toBe(156n);
		expect(run([utxo(1_000_000n)], 'max', 1.3).fee).toBe(143n); // 110 * 1.3 = 143 exactly (float: 143.00000000000003)
	});

	it('uses the largest coins first', () => {
		const small = utxo(10_000n);
		const big = utxo(900_000n);
		const mid = utxo(50_000n);
		const r = run([small, big, mid], 100_000n);
		expect(r.inputs).toEqual([big]);
	});

	it('adds coins until amount + fee is covered', () => {
		const a = utxo(60_000n);
		const b = utxo(50_000n);
		const c = utxo(1_000n);
		const r = run([a, b, c], 100_000n);
		expect(r.inputs).toEqual([a, b]);
		// 11 + 68*2 + 31 + 31 = 209
		expect(r.fee).toBe(209n);
		expect(r.outputs[1].value).toBe(110_000n - 100_000n - 209n);
	});

	it('folds dust change (545) into the fee', () => {
		// fee with change is 141, so value = amount + 141 + 545
		const r = run([utxo(100_000n + 141n + 545n)], 100_000n);
		expect(r.outputs).toEqual([{ value: 100_000n, script: dest }]);
		expect(r.fee).toBe(141n + 545n);
	});

	it('keeps change of exactly DUST', () => {
		const r = run([utxo(100_000n + 141n + DUST)], 100_000n);
		expect(r.outputs).toHaveLength(2);
		expect(r.outputs[1].value).toBe(DUST);
		expect(r.fee).toBe(141n);
	});

	it('pays a fee below the with-change price when it avoids change entirely', () => {
		// no-change vsize 11+68+31 = 110; value leaves 120 over amount: change would be negative
		const r = run([utxo(100_120n)], 100_000n);
		expect(r.outputs).toHaveLength(1);
		expect(r.fee).toBe(120n);
	});

	it('throws send.insufficient when the coins cannot cover amount + fee', () => {
		expect(code(() => run([utxo(100_000n)], 100_000n))).toBe('send.insufficient');
		expect(code(() => run([], 100_000n))).toBe('send.insufficient');
	});

	it('throws send.dust below DUST and send.amount for non-positive amounts', () => {
		expect(code(() => run([utxo(1_000_000n)], DUST - 1n))).toBe('send.dust');
		expect(code(() => run([utxo(1_000_000n)], 0n))).toBe('send.amount');
		expect(code(() => run([utxo(1_000_000n)], -5n))).toBe('send.amount');
		expect(code(() => run([utxo(1_000_000n)], 100_000n, Number.NaN))).toBe('send.feeRate');
		expect(code(() => run([utxo(1_000_000n)], 100_000n, -1))).toBe('send.feeRate');
	});

	it("'max' spends everything to one output", () => {
		const a = utxo(300_000n);
		const b = utxo(200_000n);
		const r = run([a, b], 'max');
		// 11 + 68*2 + 31 = 178
		expect(r.fee).toBe(178n);
		expect(r.inputs).toEqual([a, b]);
		expect(r.outputs).toEqual([{ value: 500_000n - 178n, script: dest }]);
	});

	it("'max' below DUST or with no coins is insufficient", () => {
		expect(code(() => run([utxo(600n)], 'max'))).toBe('send.insufficient');
		expect(code(() => run([utxo(100n)], 'max'))).toBe('send.insufficient');
		expect(code(() => run([], 'max'))).toBe('send.insufficient');
	});

	it('does not mutate the input list', () => {
		const list = [utxo(1n + 10_000n), utxo(900_000n)];
		const copy = [...list];
		run(list, 100_000n);
		expect(list).toEqual(copy);
	});

	it('estimates vsize at or above the real signed vsize across all four input types', () => {
		const utxos = ACCOUNT_KINDS.flatMap((kind, k) => [utxo(300_000n, kind, k), utxo(250_000n, kind, k + 5)]);
		for (const amount of [100_000n, 700_000n, 'max' as const]) {
			const r = run(utxos, amount);
			const tx: Tx = {
				version: 2,
				locktime: 0,
				ins: r.inputs.map((u) => ({
					txid: u.txid,
					vout: u.vout,
					sequence: 0xffffffff,
					scriptSig: new Uint8Array(0),
					witness: []
				})),
				outs: r.outputs
			};
			const prevouts = r.inputs.map((u) => ({ value: u.value, script: u.script }));
			r.inputs.forEach((u, i) => signInput(tx, i, u.kind, derivePrivateKey(seed, u.kind, u.chain, u.index), prevouts));
			// feeRate 1 means fee == estimated vsize
			expect(BigInt(vsize(tx))).toBeLessThanOrEqual(r.fee);
			expect(r.inputs.reduce((s, u) => s + u.value, 0n)).toBe(r.outputs.reduce((s, o) => s + o.value, 0n) + r.fee);
		}
	});

	it('covers a mix of kinds in one selection', () => {
		const kinds = new Set(run(
			ACCOUNT_KINDS.map((k, i) => utxo(100_000n - BigInt(i), k, i)),
			'max'
		).inputs.map((u) => u.kind));
		expect(kinds.size).toBe(4);
	});

	it('never undercounts vsize with worst-case (high-R, low-S) signatures for 1-6 inputs of each type', () => {
		let tooLong = 0;
		let worstCaseSeen = 0; // 72-byte signatures: high-R, the size INPUT_VSIZE is built for
		for (const kind of ACCOUNT_KINDS) {
			for (let count = 1; count <= 6; count++) {
				for (let round = 0; round < 12; round++) {
					const utxos = Array.from({ length: count }, (_, i) => utxo(400_000n + BigInt(round * 97 + i), kind, i + round));
					const r = run(utxos, 'max');
					const tx: Tx = {
						version: 2,
						locktime: 0,
						ins: r.inputs.map((u) => ({
							txid: u.txid,
							vout: u.vout,
							sequence: 0xfffffffe,
							scriptSig: new Uint8Array(0),
							witness: []
						})),
						outs: r.outputs
					};
					const prevouts = r.inputs.map((u) => ({ value: u.value, script: u.script }));
					r.inputs.forEach((u, i) =>
						signInput(tx, i, u.kind, derivePrivateKey(seed, u.kind, u.chain, u.index), prevouts)
					);
					// feeRate 1 means fee == estimated vsize
					expect(BigInt(vsize(tx))).toBeLessThanOrEqual(r.fee);
					for (const i of tx.ins) {
						const sig = i.witness[0] ?? i.scriptSig.slice(1);
						const len = kind === 'p2pkh' ? i.scriptSig[0] : sig.length;
						if (len === 72) worstCaseSeen++;
						if (len > 72) tooLong++;
					}
				}
			}
		}
		expect(tooLong).toBe(0);
		expect(worstCaseSeen).toBeGreaterThan(20); // the sample really contains the largest signatures
	});
});
