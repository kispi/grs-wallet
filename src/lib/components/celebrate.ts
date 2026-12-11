import type { HistoryItem } from '#lib/wallet/discover.js';

/** The transaction ids this session has already seen after its first successful sync; null until then. */
export type SeenTxids = ReadonlySet<string> | null;

/**
 * Which incoming transactions are new since the last look. Only a synced snapshot counts: the first synced snapshot
 * of a session (a fresh open, a restore, a reconnect that reset the sync) is the baseline and celebrates nothing.
 * Ids are never forgotten while synced, so a transaction that drops out of the history in a reorg and comes back,
 * or changes height, is not celebrated twice. Pure; the caller keeps `next` for the following call.
 */
export function detectIncoming(
	seen: SeenTxids,
	input: { synced: boolean; history: readonly HistoryItem[] | null }
): { next: SeenTxids; arrived: HistoryItem[] } {
	if (!input.synced || input.history === null) return { next: null, arrived: [] };
	if (seen === null) return { next: new Set(input.history.map((h) => h.txid)), arrived: [] };
	const arrived = input.history.filter((h) => h.delta > 0n && !seen.has(h.txid));
	if (arrived.length === 0 && input.history.every((h) => seen.has(h.txid))) return { next: seen, arrived };
	const next = new Set(seen);
	for (const h of input.history) next.add(h.txid);
	return { next, arrived };
}

/** Total received by a set of arrivals, in satoshis. */
export const arrivedTotal = (arrived: readonly HistoryItem[]): bigint => arrived.reduce((sum, h) => sum + h.delta, 0n);

/** Ease-out cubic, 0 to 1. */
export const easeOut = (t: number): number => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

/**
 * The balance shown `t` (0 to 1) of the way through a count-up, in whole satoshis. Integer maths only; t >= 1
 * returns exactly `to`, so the last frame is never a rounding off by one.
 */
export function countUpValue(from: bigint, to: bigint, t: number): bigint {
	if (t >= 1 || from === to) return to;
	if (t <= 0) return from;
	const STEPS = 1_000_000n;
	return from + ((to - from) * BigInt(Math.round(easeOut(t) * 1_000_000))) / STEPS;
}
