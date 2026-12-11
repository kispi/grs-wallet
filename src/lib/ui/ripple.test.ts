import { afterEach, describe, expect, it, vi } from 'vitest';
import { haptic } from './haptics.js';
import { waveBox } from './ripple.js';

const rect = { left: 10, top: 20, width: 200, height: 56 };

describe('waveBox', () => {
	it('starts where the finger landed, relative to the host', () => {
		const box = waveBox(rect, { x: 60, y: 30 });
		expect(box.x).toBe(50);
		expect(box.y).toBe(10);
	});

	it('is big enough to reach the farthest corner', () => {
		// Pressed near the top-left: the far corner is the bottom-right one.
		const box = waveBox(rect, { x: 10, y: 20 });
		expect(box.size).toBeCloseTo(2 * Math.hypot(200, 56), 6);
	});

	it('centres when there is no pointer position', () => {
		const box = waveBox(rect, null);
		expect(box.x).toBe(100);
		expect(box.y).toBe(28);
		expect(box.size).toBeCloseTo(2 * Math.hypot(100, 28), 6);
	});
});

describe('haptic', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('does nothing where there is no vibration API', () => {
		vi.stubGlobal('navigator', {});
		expect(() => haptic('tick')).not.toThrow();
	});

	it('sends a short pulse, and never throws if the device refuses', () => {
		const vibrate = vi.fn(() => {
			throw new Error('blocked');
		});
		vi.stubGlobal('navigator', { vibrate });
		vi.stubGlobal('matchMedia', () => ({ matches: false }));
		expect(() => haptic('tick')).not.toThrow();
		expect(vibrate).toHaveBeenCalledWith(6);
	});

	it('stays quiet when the person asked for reduced motion', () => {
		const vibrate = vi.fn();
		vi.stubGlobal('navigator', { vibrate });
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		haptic('confirm');
		expect(vibrate).not.toHaveBeenCalled();
	});
});
