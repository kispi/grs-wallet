import type { Chain } from '../chains.js';
import type { AccountKind } from './keys.js';
import type { TxOut } from './tx.js';

export interface Utxo {
	txid: string;
	vout: number;
	value: bigint;
	script: Uint8Array;
	kind: AccountKind;
	chain: 0 | 1;
	index: number;
	height: number;
}

export type SendErrorCode =
	| 'send.insufficient'
	| 'send.dust'
	| 'send.amount'
	| 'send.feeRate'
	| 'send.inProgress'
	| 'send.signFailed'
	| 'send.stale';

export class SendError extends Error {
	code: SendErrorCode;
	constructor(code: SendErrorCode) {
		super(code);
		this.name = 'SendError';
		this.code = code;
	}
}

// Worst-case virtual size of one input, per spending type.
const INPUT_VSIZE: Record<AccountKind, number> = { p2wpkh: 68, p2tr: 58, 'p2sh-p2wpkh': 91, p2pkh: 148 };
const TX_OVERHEAD = 11;
const outputVsize = (script: Uint8Array): number => 9 + script.length;

export function selectCoins(args: {
	chain: Chain;
	utxos: Utxo[];
	destination: Uint8Array;
	amount: bigint | 'max';
	feeRate: number;
	changeScript: Uint8Array;
}): { inputs: Utxo[]; outputs: TxOut[]; fee: bigint } {
	const { chain, utxos, destination, amount, feeRate, changeScript } = args;
	if (!Number.isFinite(feeRate) || feeRate < 0) throw new SendError('send.feeRate');
	if (amount !== 'max') {
		if (amount <= 0n) throw new SendError('send.amount');
		if (amount < chain.dust) throw new SendError('send.dust');
	}

	// Integer math: the rate is taken in milli-sat/vB so 1.1 * 100 is exactly 110, not 110.00000000000001.
	const milliRate = BigInt(Math.round(feeRate * 1000));
	const feeFor = (vbytes: number): bigint => (BigInt(vbytes) * milliRate + 999n) / 1000n;
	const sorted = [...utxos].sort((a, b) => (a.value < b.value ? 1 : a.value > b.value ? -1 : 0));
	const baseVsize = (inputs: Utxo[]): number =>
		TX_OVERHEAD + inputs.reduce((n, u) => n + INPUT_VSIZE[u.kind], 0) + outputVsize(destination);

	if (amount === 'max') {
		const total = sorted.reduce((s, u) => s + u.value, 0n);
		const fee = feeFor(baseVsize(sorted));
		const value = total - fee;
		if (sorted.length === 0 || value < chain.dust) throw new SendError('send.insufficient');
		return { inputs: sorted, outputs: [{ value, script: destination }], fee };
	}

	const inputs: Utxo[] = [];
	let total = 0n;
	for (const u of sorted) {
		inputs.push(u);
		total += u.value;
		const base = baseVsize(inputs);
		// Enough to pay the amount with no change output at all.
		if (total < amount + feeFor(base)) continue;
		const feeWithChange = feeFor(base + outputVsize(changeScript));
		const change = total - amount - feeWithChange;
		const payment = { value: amount, script: destination };
		if (change >= chain.dust) {
			return { inputs, outputs: [payment, { value: change, script: changeScript }], fee: feeWithChange };
		}
		// Change would be dust (or negative): drop it and let the miner have the remainder.
		return { inputs, outputs: [payment], fee: total - amount };
	}
	throw new SendError('send.insufficient');
}
