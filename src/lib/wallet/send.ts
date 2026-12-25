import type { Chain, ChainId } from '../chains.js';
import { AddressError, decodeAddress } from '../grs/address.js';
import { SendError, selectCoins, type Utxo } from '../grs/coinselect.js';
import { derivePrivateKey, deriveOutput, type Xpubs } from '../grs/keys.js';
import { signInput, verifyInput, type Prevout } from '../grs/sign.js';
import { serializeTx, vsize, type Tx } from '../grs/tx.js';
import type { Snapshot } from './discover.js';

/** An unsigned payment: what the confirmation screen shows and what `signDraft` signs. */
export interface Draft {
	/** The coin it was built for; it is never signed as another. */
	chain: ChainId;
	destination: string;
	amount: bigint;
	fee: bigint;
	/** amount + fee */
	total: bigint;
	inputs: Utxo[];
	tx: Tx;
}

/** Below the floor is raised to it; non-finite or above the ceiling (a fat-finger guard) is refused. */
export function normalizeFeeRate(chain: Chain, rate: number): number {
	if (!Number.isFinite(rate) || rate > chain.fee.max) throw new SendError('send.feeRate');
	return Math.max(rate, chain.fee.min);
}

/**
 * The rate used when the person does not type one: the highest of the relay minimum, the server's estimate and the
 * chain's floor, but never above the chain's default ceiling, so a hostile server cannot make it expensive.
 */
export function defaultFeeRate(chain: Chain, relay: number, estimate: number | null): number {
	return Math.min(Math.max(relay, estimate ?? 0, chain.fee.floor), chain.fee.defaultCeiling);
}

/** The script of the next unused change address. */
export function nextChangeScript(chain: Chain, xpubs: Xpubs, snapshot: Snapshot): Uint8Array {
	const kind = chain.primaryKind;
	return deriveOutput(chain, xpubs[kind]!, kind, 1, snapshot.nextIndex[kind].change).script;
}

export function buildDraft(args: {
	chain: Chain;
	snapshot: Snapshot;
	xpubs: Xpubs;
	destination: string;
	amount: bigint | 'max';
	feeRate: number;
}): Draft {
	const { chain, snapshot, xpubs, destination, amount } = args;
	const feeRate = normalizeFeeRate(chain, args.feeRate);
	const decoded = decodeAddress(chain, destination);
	if (decoded.type === 'p2tr' && !chain.taprootSend) throw new AddressError('address.taprootSend');
	const script = decoded.script;
	const changeScript = nextChangeScript(chain, xpubs, snapshot);
	const sel = selectCoins({ chain, utxos: snapshot.utxos, destination: script, amount, feeRate, changeScript });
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
	return { chain: chain.id, destination, amount: paid, fee: sel.fee, total: paid + sel.fee, inputs: sel.inputs, tx };
}

/**
 * Checks, from the draft alone, that it pays exactly what it claims: the destination output, at most one change
 * output to our own change script, and a fee equal to inputs minus outputs. `prevouts` must be the
 * hash-verified outputs behind `draft.inputs`.
 */
export function checkDraft(chain: Chain, draft: Draft, prevouts: Prevout[], changeScript: Uint8Array): void {
	const bad = () => new SendError('send.signFailed');
	if (draft.chain !== chain.id) throw bad();
	const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
	const { outs } = draft.tx;
	if (outs.length < 1 || outs.length > 2) throw bad();
	if (!same(outs[0].script, decodeAddress(chain, draft.destination).script) || outs[0].value !== draft.amount) throw bad();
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
export function signDraft(chain: Chain, draft: Draft, seed: Uint8Array, prevTxs: Map<string, Tx>): Uint8Array {
	if (draft.chain !== chain.id) throw new SendError('send.signFailed');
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
			const key = derivePrivateKey(chain, seed, u.kind, u.chain, u.index);
			keys.push(key);
			signInput(chain, tx, i, u.kind, key, prevouts);
		});
		if (!tx.ins.every((_, i) => verifyInput(chain, tx, i, prevouts))) throw new SendError('send.signFailed');
		if (draft.fee > BigInt(chain.fee.max) * BigInt(vsize(tx))) throw new SendError('send.signFailed');
		return serializeTx(tx);
	} finally {
		for (const k of keys) k.fill(0);
	}
}

/** Deep copy by hand (structuredClone throws on UI state proxies), so what is checked is what is signed. */
export function cloneDraft(d: Draft): Draft {
	return {
		chain: d.chain,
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
