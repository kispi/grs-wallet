/**
 * Tiny haptic pulses, where the device has them (Android Chrome; iOS Safari has no Vibration API). Optional by design:
 * every call is guarded and a failure or a missing API is silent.
 */
const PULSES = {
	/** A key or a switch under the finger. */
	tick: 6,
	/** A decision taken (copied, saved). */
	confirm: [8, 36, 8]
} as const;

export type Haptic = keyof typeof PULSES;

export function haptic(kind: Haptic = 'tick'): void {
	try {
		if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
		// Someone who asked for less motion probably wants less buzzing too.
		if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		const pulse = PULSES[kind];
		navigator.vibrate(typeof pulse === 'number' ? pulse : [...pulse]);
	} catch {
		// Haptics are optional.
	}
}
