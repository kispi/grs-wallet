import { decodeAddress } from '../grs/address.js';
import { SendError, selectCoins, type Utxo } from '../grs/coinselect.js';
import { derivePrivateKey, deriveOutput, type AccountKind } from '../grs/keys.js';
import { signInput, verifyInput, type Prevout } from '../grs/sign.js';
import { serializeTx, type Tx } from '../grs/tx.js';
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
	const script = decodeAddress(destination).script;
	const changeScript = deriveOutput(xpubs.p2wpkh, 'p2wpkh', 1, snapshot.nextIndex.p2wpkh.change).script;
	const sel = selectCoins({ utxos: snapshot.utxos, destination: script, amount, feeRate, changeScript });
	const tx: Tx = {
		version: 2,
		ins: sel.inputs.map((u) => ({
			txid: u.txid,
			vout: u.vout,
			sequence: 0xfffffffd, // opts in to replacement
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
 * Signs a copy of the draft's transaction and returns the serialized result. Every input is verified against
 * its prevout script before returning, because signInput itself does not check that the key fits the script.
 * `prevTxs` must hold the (hash-verified) transaction behind every input.
 */
export function signDraft(draft: Draft, seed: Uint8Array, prevTxs: Map<string, Tx>): Uint8Array {
	const tx = structuredClone(draft.tx);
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
		return serializeTx(tx);
	} finally {
		for (const k of keys) k.fill(0);
	}
}
