import { expect, test } from 'vitest';
import { dismissDistance, FLICK_MIN_PX, FLICK_PX_PER_MS, releaseAction, sheetOffset, TAP_MAX_MOVE_PX, TAP_MAX_MS, type Release } from '#lib/sheetDrag.js';

const base: Release = { dy: 0, maxMove: 0, durationMs: 1000, velocity: 0, height: 400, dismissable: true, onPill: false };
const act = (r: Partial<Release>) => releaseAction({ ...base, ...r });

test('dismiss distance is the smaller of 25% of the sheet and 120px', () => {
	expect(dismissDistance(400)).toBe(100);
	expect(dismissDistance(800)).toBe(120);
	expect(dismissDistance(480)).toBe(120);
});

test('slow drag: snaps at the threshold, dismisses just past it', () => {
	expect(act({ dy: 100, maxMove: 100 })).toBe('snap');
	expect(act({ dy: 101, maxMove: 101 })).toBe('dismiss');
	expect(act({ dy: 120, maxMove: 120, height: 900 })).toBe('snap');
	expect(act({ dy: 121, maxMove: 121, height: 900 })).toBe('dismiss');
});

test('tiny accidental drags and upward drags never dismiss', () => {
	expect(act({ dy: 10, maxMove: 10 })).toBe('snap');
	expect(act({ dy: -300, maxMove: 300 })).toBe('snap');
	expect(act({ dy: -300, maxMove: 300, velocity: -2 })).toBe('snap');
});

test('a flick dismisses after enough travel and fast enough, both sides of each boundary', () => {
	expect(act({ dy: FLICK_MIN_PX, maxMove: FLICK_MIN_PX, velocity: FLICK_PX_PER_MS + 0.01 })).toBe('dismiss');
	expect(act({ dy: FLICK_MIN_PX - 1, maxMove: FLICK_MIN_PX - 1, velocity: 3 })).toBe('snap');
	expect(act({ dy: 60, maxMove: 60, velocity: FLICK_PX_PER_MS })).toBe('snap');
	expect(act({ dy: 60, maxMove: 60, velocity: FLICK_PX_PER_MS + 0.01 })).toBe('dismiss');
	expect(act({ dy: 60, maxMove: 60, velocity: -1 })).toBe('snap');
});

test('a non-dismissable sheet always snaps back', () => {
	expect(act({ dy: 500, maxMove: 500, dismissable: false })).toBe('snap');
	expect(act({ dy: 60, maxMove: 60, velocity: 3, dismissable: false })).toBe('snap');
	expect(act({ maxMove: 2, durationMs: 100, onPill: true, dismissable: false })).toBe('snap');
});

test('a tap on the pill dismisses; wobble, a long press or a tap elsewhere does not', () => {
	expect(act({ dy: 2, maxMove: 2, durationMs: 100, onPill: true })).toBe('dismiss');
	expect(act({ dy: TAP_MAX_MOVE_PX - 1, maxMove: TAP_MAX_MOVE_PX - 1, durationMs: TAP_MAX_MS - 1, onPill: true })).toBe('dismiss');
	expect(act({ dy: 10, maxMove: 10, durationMs: 100, onPill: true })).toBe('snap');
	expect(act({ dy: TAP_MAX_MOVE_PX, maxMove: TAP_MAX_MOVE_PX, durationMs: 100, onPill: true })).toBe('snap');
	expect(act({ maxMove: 1, durationMs: TAP_MAX_MS, onPill: true })).toBe('snap');
	expect(act({ maxMove: 1, durationMs: 100, onPill: false })).toBe('snap');
});

test('a wobble past the tap limit that returns to the start is not a tap', () => {
	expect(act({ dy: 0, maxMove: 12, durationMs: 100, onPill: true })).toBe('snap');
});

test('offset follows the pointer 1:1 downward on a dismissable sheet', () => {
	expect(sheetOffset(0, true)).toBe(0);
	expect(sheetOffset(37, true)).toBe(37);
	expect(sheetOffset(700, true)).toBe(700);
});

test('upward drags are rubber-banded and capped at 24px', () => {
	expect(sheetOffset(-10, true)).toBeCloseTo(-2);
	expect(sheetOffset(-60, true)).toBeCloseTo(-12);
	expect(sheetOffset(-500, true)).toBe(-24);
	expect(sheetOffset(-500, false)).toBe(-24);
});

test('a non-dismissable sheet follows only a little downward, capped at 32px', () => {
	expect(sheetOffset(50, false)).toBeGreaterThan(0);
	expect(sheetOffset(50, false)).toBeLessThan(50);
	expect(sheetOffset(900, false)).toBe(32);
});
