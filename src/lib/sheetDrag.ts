// Pure maths for dragging a bottom sheet by its handle; the pointer wiring lives in ModalProvider.svelte.

/** A release faster than this (px per ms) after at least `FLICK_MIN_PX` of travel is a flick. */
export const FLICK_PX_PER_MS = 0.5;
export const FLICK_MIN_PX = 24;
/** A press on the handle pill that moves less than this and ends sooner than `TAP_MAX_MS` is a tap. */
export const TAP_MAX_MOVE_PX = 8;
export const TAP_MAX_MS = 400;
const UP_RESISTANCE = 0.2;
const UP_CAP_PX = 24;
const LOCKED_RESISTANCE = 0.3;
const LOCKED_CAP_PX = 32;

export interface Release {
	/** Pointer travel from the start, positive downward. */
	dy: number;
	/** Farthest the pointer got from the start in any direction. */
	maxMove: number;
	durationMs: number;
	/** Recent downward speed in px per ms (negative when moving up). */
	velocity: number;
	/** Sheet height in px. */
	height: number;
	dismissable: boolean;
	/** The press started on the handle pill itself, not elsewhere in the grab strip. */
	onPill: boolean;
}

/** How far down a slow drag must go: a quarter of the sheet, but never more than 120px. */
export function dismissDistance(height: number): number {
	return Math.min(height * 0.25, 120);
}

/** What a release does: fold the sheet away or spring back. */
export function releaseAction(r: Release): 'dismiss' | 'snap' {
	if (!r.dismissable) return 'snap';
	if (r.onPill && r.maxMove < TAP_MAX_MOVE_PX && r.durationMs < TAP_MAX_MS) return 'dismiss';
	if (r.dy <= 0) return 'snap';
	if (r.dy > dismissDistance(r.height)) return 'dismiss';
	return r.dy >= FLICK_MIN_PX && r.velocity > FLICK_PX_PER_MS ? 'dismiss' : 'snap';
}

/** The sheet's displayed translation (px, positive downward) for a raw pointer travel. */
export function sheetOffset(dy: number, dismissable: boolean): number {
	if (dy < 0) return -Math.min(UP_CAP_PX, -dy * UP_RESISTANCE);
	return dismissable ? dy : Math.min(LOCKED_CAP_PX, dy * LOCKED_RESISTANCE);
}
