import { describe, expect, it } from 'vitest';
import type { HistoryItem } from '#lib/wallet/discover.js';
import { arrivedTotal, countUpValue, detectIncoming, easeOut, type SeenTxids } from './celebrate.js';

const tx = (id: string, delta: bigint, height = 1): HistoryItem => ({ txid: id, height, time: null, delta, outputs: [] });
const A = tx('a'.repeat(64), 100n);
const B = tx('b'.repeat(64), 250n);
const C = tx('c'.repeat(64), 400n);
const OUT = tx('d'.repeat(64), -50n);

describe('detectIncoming', () => {
	it('celebrates nothing before the first sync and stays unarmed', () => {
		const r = detectIncoming(null, { synced: false, history: [A] });
		expect(r).toEqual({ next: null, arrived: [] });
		expect(detectIncoming(null, { synced: true, history: null })).toEqual({ next: null, arrived: [] });
	});

	it('treats the first synced snapshot as the baseline (open, restore): everything in it is old', () => {
		const r = detectIncoming(null, { synced: true, history: [A, B, OUT] });
		expect(r.arrived).toEqual([]);
		expect([...r.next!].sort()).toEqual([A.txid, B.txid, OUT.txid].sort());
	});

	it('reports an incoming transaction that arrives after the baseline, once', () => {
		let seen: SeenTxids = detectIncoming(null, { synced: true, history: [A] }).next;
		const first = detectIncoming(seen, { synced: true, history: [B, A] });
		expect(first.arrived).toEqual([B]);
		seen = first.next;
		expect(detectIncoming(seen, { synced: true, history: [B, A] }).arrived).toEqual([]);
	});

	it('combines several arrivals into one result', () => {
		const seen = detectIncoming(null, { synced: true, history: [A] }).next;
		const r = detectIncoming(seen, { synced: true, history: [C, B, A] });
		expect(r.arrived).toEqual([C, B]);
		expect(arrivedTotal(r.arrived)).toBe(650n);
	});

	it('does not celebrate outgoing transactions or confirmations of known ones', () => {
		const seen = detectIncoming(null, { synced: true, history: [tx(A.txid, 100n, 0)] }).next;
		expect(detectIncoming(seen, { synced: true, history: [OUT, tx(A.txid, 100n, 5)] }).arrived).toEqual([]);
	});

	it('does not celebrate twice when a transaction leaves the history in a reorg and comes back', () => {
		let seen = detectIncoming(null, { synced: true, history: [A] }).next;
		const r1 = detectIncoming(seen, { synced: true, history: [B, A] });
		expect(r1.arrived).toEqual([B]);
		seen = r1.next;
		const gone = detectIncoming(seen, { synced: true, history: [A] });
		expect(gone.arrived).toEqual([]);
		const back = detectIncoming(gone.next, { synced: true, history: [tx(B.txid, 250n, 0), A] });
		expect(back.arrived).toEqual([]);
	});

	it('starts over after the sync is lost (reconnect, wipe, restore of another wallet)', () => {
		const seen = detectIncoming(null, { synced: true, history: [A] }).next;
		const lost = detectIncoming(seen, { synced: false, history: [A] });
		expect(lost.next).toBeNull();
		const again = detectIncoming(lost.next, { synced: true, history: [C, A] });
		expect(again.arrived).toEqual([]);
	});

	it('does not mutate the previous set', () => {
		const seen = detectIncoming(null, { synced: true, history: [A] }).next!;
		detectIncoming(seen, { synced: true, history: [B, A] });
		expect(seen.size).toBe(1);
	});
});

describe('countUpValue', () => {
	it('starts on `from` and ends exactly on `to`', () => {
		expect(countUpValue(123n, 98765432109n, 0)).toBe(123n);
		expect(countUpValue(123n, 98765432109n, 1)).toBe(98765432109n);
		expect(countUpValue(123n, 98765432109n, 1.5)).toBe(98765432109n);
		expect(countUpValue(5n, 5n, 0.4)).toBe(5n);
	});

	it('moves monotonically in whole satoshis, up and down, with ease-out', () => {
		const up = Array.from({ length: 21 }, (_, i) => countUpValue(0n, 10_500_000_000_000_000n, i / 20));
		for (let i = 1; i < up.length; i++) expect(up[i]! >= up[i - 1]!).toBe(true);
		expect(up[10]! > 5_250_000_000_000_000n).toBe(true); // eased: past halfway at t = 0.5
		const down = Array.from({ length: 21 }, (_, i) => countUpValue(900n, 100n, i / 20));
		for (let i = 1; i < down.length; i++) expect(down[i]! <= down[i - 1]!).toBe(true);
		expect(down[20]).toBe(100n);
	});

	it('never leaves the range between the two values', () => {
		for (let i = 0; i <= 50; i++) {
			const v = countUpValue(1000n, 1234567n, i / 50);
			expect(v >= 1000n && v <= 1234567n).toBe(true);
		}
	});

	it('easeOut is 0 at 0 and 1 at 1', () => {
		expect(easeOut(0)).toBe(0);
		expect(easeOut(1)).toBe(1);
		expect(easeOut(-1)).toBe(0);
	});
});
