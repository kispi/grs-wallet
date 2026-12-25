import { formatAmount, parseAmount } from '#lib/grs/amount.js';
import { parsePaymentText } from '#lib/grs/uri.js';
import type { ConnectionStatus } from '#lib/backend/types.js';
import type { Chain } from '#lib/chains.js';

export type SendStep = 'recipient' | 'amount' | 'confirm';

const MAX_DECIMALS = 8;

/** Whole digits of the largest amount the coin allows: more can never parse. */
const maxWholeDigits = (chain: Chain): number => (chain.maxAmount / 100_000_000n).toString().length;

/** One press on the amount keypad: a digit, `.`, or `back`. Returns the new text; unknown keys change nothing. */
export function keypadPress(chain: Chain, value: string, key: string): string {
	if (key === 'back') return value.slice(0, -1);
	if (key === '.') return value.includes('.') ? value : `${value || '0'}.`;
	if (!/^\d$/.test(key)) return value;
	const dot = value.indexOf('.');
	if (dot >= 0) return value.length - dot - 1 >= MAX_DECIMALS ? value : value + key;
	if (value === '0') return key; // no "00" or "05"
	return value.length >= maxWholeDigits(chain) ? value : value + key;
}

/** Maps a physical key press to a keypad key, or null when it is not an amount key (or is part of a shortcut). */
export function keyFromEvent(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): string | null {
	if (e.ctrlKey || e.metaKey || e.altKey) return null;
	if (/^\d$/.test(e.key) || e.key === '.') return e.key;
	if (e.key === ',') return '.';
	if (e.key === 'Backspace') return 'back';
	return null;
}

export interface SendFormInput {
	chain: Chain;
	addressText: string;
	amountText: string;
	isMax: boolean;
	feeRateText: string;
}

export interface SendFormResult {
	destination?: string;
	amount?: bigint | 'max';
	/** Left undefined when the field is empty, so the wallet picks the rate from what the server says. */
	feeRate?: number;
	/** Error codes (`i18n.error` translates them). */
	errors: { address?: string; amount?: string; feeRate?: string };
}

export function validateSendForm(input: SendFormInput): SendFormResult {
	const result: SendFormResult = { errors: {} };
	const { chain } = input;

	try {
		result.destination = parsePaymentText(chain, input.addressText).address;
	} catch (e) {
		const code = (e as { code?: unknown }).code;
		result.errors.address = typeof code === 'string' && code.startsWith('address.') ? code : 'address.invalid';
	}

	if (input.isMax) {
		result.amount = 'max';
	} else {
		const sats = parseAmount(chain, input.amountText);
		if (sats === null) result.errors.amount = 'send.amount';
		else result.amount = sats;
	}

	const fee = input.feeRateText.trim();
	if (fee !== '') {
		const n = /^\d+$/.test(fee) ? Number(fee) : NaN;
		if (Number.isInteger(n) && n >= chain.fee.min && n <= chain.fee.max) result.feeRate = n;
		else result.errors.feeRate = 'send.feeRate';
	}
	return result;
}

export type FeeWarning = 'send.warn.feeShare' | 'send.warn.feeRate';

/**
 * Reasons to look twice at the fee on the confirm step. `feeRate` is the rate the person typed (undefined = the
 * default, which the wallet already caps at the chain's default ceiling).
 */
export function feeWarnings(args: { chain: Chain; amount: bigint; fee: bigint; feeRate: number | undefined }): FeeWarning[] {
	const out: FeeWarning[] = [];
	if (args.fee * 10n > args.amount) out.push('send.warn.feeShare');
	if (args.feeRate !== undefined && args.feeRate > args.chain.fee.defaultCeiling) out.push('send.warn.feeRate');
	return out;
}

/** First and last 8 characters, enough to recognise an address on the amount step. */
export function shortAddress(address: string): string {
	return address.length <= 16 ? address : `${address.slice(0, 8)}…${address.slice(-8)}`;
}

/**
 * Where a scanned, pasted or linked payment leads. Always the amount step (it holds the draft the confirm step
 * needs); with an amount already present it moves on to confirm by itself once the draft is ready.
 */
export function entryStep(parsed: { address: string; amount?: bigint }): {
	step: SendStep;
	amountText: string;
	autoAdvance: boolean;
} {
	return {
		step: 'amount',
		amountText: parsed.amount === undefined ? '' : formatAmount(parsed.amount),
		autoAdvance: parsed.amount !== undefined
	};
}

export type FailureOutcome = 'retry-password' | 'amount' | 'close' | 'stay';

/** What the sheet does when `wallet.send` fails. */
export function sendFailureOutcome(code: string): FailureOutcome {
	switch (code) {
		case 'vault.wrongPassword':
			return 'retry-password'; // keep the draft, ask again
		case 'send.stale':
			return 'amount'; // coins changed: prepare again
		case 'backend.timeout':
			return 'close'; // may have gone out: never offer a blind retry, history shows the truth
		default:
			return 'stay';
	}
}

/** Waiting for the first sync of this session: a neutral state, not an error. A dropped connection or a failed sync is not "syncing". */
export function isSyncing(wallet: { synced: boolean; connection: ConnectionStatus; syncError?: unknown }): boolean {
	return !wallet.synced && wallet.connection !== 'offline' && !wallet.syncError;
}

export interface Preparer<I> {
	/** Starts (or restarts) the countdown; an earlier unfinished request is dropped. */
	request(input: I): void;
	/** Drops the pending request and any answer still in flight. */
	cancel(): void;
}

/**
 * Debounces `prepare` and delivers only the answer to the latest request: a slower earlier answer, or one that
 * arrives after `cancel`, is discarded.
 */
export function createPreparer<I, R>(opts: {
	delayMs: number;
	prepare: (input: I) => Promise<R>;
	onBusy: (busy: boolean) => void;
	onResult: (result: R) => void;
	onError: (error: unknown) => void;
}): Preparer<I> {
	let run = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const cancel = () => {
		clearTimeout(timer);
		run++;
		opts.onBusy(false);
	};
	return {
		cancel,
		request(input) {
			clearTimeout(timer);
			const mine = ++run;
			opts.onBusy(true);
			timer = setTimeout(async () => {
				try {
					const result = await opts.prepare(input);
					if (mine === run) opts.onResult(result);
				} catch (e) {
					if (mine === run) opts.onError(e);
				} finally {
					if (mine === run) opts.onBusy(false);
				}
			}, opts.delayMs);
		}
	};
}
