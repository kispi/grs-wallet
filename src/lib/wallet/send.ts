import { AddressError, decodeAddress } from '../grs/address.js';
import { TAPROOT_SEND } from '../grs/params.js';
import { SendError, selectCoins, type Utxo } from '../grs/coinselect.js';
import { derivePrivateKey, deriveOutput, type AccountKind } from '../grs/keys.js';
import { signInput, verifyInput, type Prevout } from '../grs/sign.js';
import { serializeTx, vsize, type Tx } from '../grs/tx.js';
import type { Snapshot } from './discover.js';

/** An unsigned payment: what the confirmation screen shows and what `signDraft` signs. */
export interface Draft {
	destination: string;
	amount: bigint;
	fee: bigint;
	/** amount + fee */
	total: bigint;
	inputs: Utxo[];
	tx: Tx;
}

export const MIN_FEE_RATE = 1;
export const MAX_FEE_RATE = 1000;
/** Ceiling for a fee rate the server picked (relay fee); the person's own rate may go up to MAX_FEE_RATE. */
export const MAX_DEFAULT_FEE_RATE = 20;

/** Below the floor is raised to it; non-finite or above the ceiling (a fat-finger guard) is refused. */
export function normalizeFeeRate(rate: number): number {
	if (!Number.isFinite(rate) || rate > MAX_FEE_RATE) throw new SendError('send.feeRate');
	return Math.max(rate, MIN_FEE_RATE);
}

export function buildDraft(args: {
	snapshot: Snapshot;
	xpubs: Record<AccountKind, string>;
	destination: string;
	amount: bigint | 'max';
	feeRate: number;
}): Draft {
	const { snapshot, xpubs, destination, amount } = args;
	const feeRate = normalizeFeeRate(args.feeRate);
	const decoded = decodeAddress(destination);
	if (decoded.type === 'p2tr' && !TAPROOT_SEND) throw new AddressError('address.taprootSend');
	const script = decoded.script;
	const changeScript = deriveOutput(xpubs.p2wpkh, 'p2wpkh', 1, snapshot.nextIndex.p2wpkh.change).script;
	const sel = selectCoins({ utxos: snapshot.utxos, destination: script, amount, feeRate, changeScript });
	const tx: Tx = {
		version: 2,
		ins: sel.inputs.map((u) => ({
			txid: u.txid,
			vout: u.vout,
			sequence: 0xfffffffe, // locktime stays enabled, replacement is not signalled (no RBF)
			scriptSig: new Uint8Array(0),
			witness: []
		})),
		outs: sel.outputs,
		locktime: 0
	};
	const paid = sel.outputs[0].value;
	return { destination, amount: paid, fee: sel.fee, total: paid + sel.fee, inputs: sel.inputs, tx };
}

/**
 * Checks, from the draft alone, that it pays exactly what it claims: the destination output, at most one change
 * output to our own p2wpkh change script, and a fee equal to inputs minus outputs. `prevouts` must be the
 * hash-verified outputs behind `draft.inputs`.
 */
export function checkDraft(draft: Draft, prevouts: Prevout[], changeScript: Uint8Array): void {
	const bad = () => new SendError('send.signFailed');
	const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
	const { outs } = draft.tx;
	if (outs.length < 1 || outs.length > 2) throw bad();
	if (!same(outs[0].script, decodeAddress(draft.destination).script) || outs[0].value !== draft.amount) throw bad();
	if (outs.length === 2 && !same(outs[1].script, changeScript)) throw bad();
	if (prevouts.length !== draft.inputs.length || prevouts.length === 0) throw bad();
	const inTotal = prevouts.reduce((s, p) => s + p.value, 0n);
	const outTotal = outs.reduce((s, o) => s + o.value, 0n);
	if (inTotal - outTotal !== draft.fee || draft.total !== draft.amount + draft.fee || draft.fee < 0n) throw bad();
}

/**
 * Signs a copy of the draft's transaction and returns the serialized result. Every input is verified against
 * its prevout script before returning, because signInput itself does not check that the key fits the script.
 * `prevTxs` must hold the (hash-verified) transaction behind every input.
 */
export function signDraft(draft: Draft, seed: Uint8Array, prevTxs: Map<string, Tx>): Uint8Array {
	// Copied by hand: structuredClone throws on the proxies a UI state store wraps drafts in.
	const tx: Tx = {
		version: draft.tx.version,
		locktime: draft.tx.locktime,
		ins: draft.tx.ins.map((i) => ({
			txid: i.txid,
			vout: i.vout,
			sequence: i.sequence,
			scriptSig: Uint8Array.from(i.scriptSig),
			witness: i.witness.map((w) => Uint8Array.from(w))
		})),
		outs: draft.tx.outs.map((o) => ({ value: o.value, script: Uint8Array.from(o.script) }))
	};
	const prevouts: Prevout[] = draft.inputs.map((u) => {
		const out = prevTxs.get(u.txid)?.outs[u.vout];
		if (!out) throw new SendError('send.signFailed');
		return out;
	});
	const aligned = draft.inputs.every((u, i) => tx.ins[i]?.txid === u.txid && tx.ins[i].vout === u.vout);
	if (!aligned || tx.ins.length !== draft.inputs.length) throw new SendError('send.signFailed');
	const keys: Uint8Array[] = [];
	try {
		draft.inputs.forEach((u, i) => {
			const key = derivePrivateKey(seed, u.kind, u.chain, u.index);
			keys.push(key);
			signInput(tx, i, u.kind, key, prevouts);
		});
		if (!tx.ins.every((_, i) => verifyInput(tx, i, prevouts))) throw new SendError('send.signFailed');
		if (draft.fee > BigInt(MAX_FEE_RATE) * BigInt(vsize(tx))) throw new SendError('send.signFailed');
		return serializeTx(tx);
	} finally {
		for (const k of keys) k.fill(0);
	}
}

/** Deep copy by hand (structuredClone throws on UI state proxies), so what is checked is what is signed. */
export function cloneDraft(d: Draft): Draft {
	return {
		destination: d.destination,
		amount: d.amount,
		fee: d.fee,
		total: d.total,
		inputs: d.inputs.map((u) => ({ ...u, script: Uint8Array.from(u.script) })),
		tx: {
			version: d.tx.version,
			locktime: d.tx.locktime,
			ins: d.tx.ins.map((i) => ({
				txid: i.txid,
				vout: i.vout,
				sequence: i.sequence,
				scriptSig: Uint8Array.from(i.scriptSig),
				witness: i.witness.map((w) => Uint8Array.from(w))
			})),
			outs: d.tx.outs.map((o) => ({ value: o.value, script: Uint8Array.from(o.script) }))
		}
	};
}
