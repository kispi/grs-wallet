import { haptic } from './haptics.js';

/**
 * Material-style press feedback: a circle grows from where the finger landed and fades when it lifts.
 *
 * Use it on one element (`use:ripple`) or once on a container (`use:ripple={{ delegate: RIPPLE_TARGETS }}`) to cover every
 * button and link inside it, which is how the app does it. The wave is drawn in a clipping layer that is the host's own
 * child, so the host keeps its overflow. Keyboard activation draws nothing (the focus ring is that feedback), and so does
 * `prefers-reduced-motion`. Elements can opt out with `data-no-ripple`; `data-haptic` adds a tiny vibration on touch.
 */

/** Everything that acts when tapped. */
export const RIPPLE_TARGETS = "button, a[href], [role='button'], summary";

const GROW_MS = 460;
const FADE_MS = 320;
const START_ALPHA = 0.16;

export interface RippleOptions {
	/** A selector: handle presses on matching descendants instead of on the node itself. */
	delegate?: string;
	/** Start the wave at the centre, e.g. for a round icon button. */
	center?: boolean;
}

export interface WaveBox {
	/** Centre of the circle, relative to the host's top-left. */
	x: number;
	y: number;
	/** Diameter that reaches the farthest corner from (x, y), so the wave always covers the host. */
	size: number;
}

/** Where the wave starts and how big it must grow. `point` is the pointer in viewport coordinates. */
export function waveBox(rect: { left: number; top: number; width: number; height: number }, point: { x: number; y: number } | null): WaveBox {
	const x = point ? point.x - rect.left : rect.width / 2;
	const y = point ? point.y - rect.top : rect.height / 2;
	const radius = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
	return { x, y, size: radius * 2 };
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const isDisabled = (el: HTMLElement) =>
	(el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true' || el.closest('fieldset:disabled') !== null;

function layerOf(host: HTMLElement): HTMLElement {
	let layer = host.querySelector<HTMLElement>(':scope > [data-ripple-layer]');
	// A framework may have replaced the host's content since the last press; draw a new layer then.
	if (!layer) {
		layer = document.createElement('span');
		layer.setAttribute('data-ripple-layer', '');
		layer.setAttribute('aria-hidden', 'true');
		host.append(layer);
	}
	return layer;
}

function press(host: HTMLElement, e: PointerEvent, center: boolean) {
	if (e.pointerType === 'mouse' && e.button !== 0) return;
	if (!e.isPrimary || host.hasAttribute('data-no-ripple') || host.closest('[aria-hidden="true"]') || isDisabled(host)) return;
	if (e.pointerType === 'touch' && host.hasAttribute('data-haptic')) haptic('tick');
	if (reducedMotion()) return;
	const rect = host.getBoundingClientRect();
	if (rect.width === 0 || rect.height === 0) return;

	const { x, y, size } = waveBox(rect, center ? null : { x: e.clientX, y: e.clientY });
	const wave = document.createElement('span');
	wave.setAttribute('data-ripple-wave', '');
	// CSSOM writes, not a style attribute: they are not subject to the page's style-src.
	wave.style.left = `${x - size / 2}px`;
	wave.style.top = `${y - size / 2}px`;
	wave.style.width = wave.style.height = `${size}px`;
	layerOf(host).append(wave);

	const grow = wave.animate([{ transform: 'scale(0.1)' }, { transform: 'scale(1)' }], { duration: GROW_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'forwards' });

	let released = false;
	const release = () => {
		if (released) return;
		released = true;
		host.removeEventListener('pointerup', release);
		host.removeEventListener('pointercancel', release);
		host.removeEventListener('pointerleave', release);
		// Never fade while the wave is still opening: finish the spread, then let it go.
		void grow.finished.then(
			() => fade(),
			() => wave.remove()
		);
	};
	const fade = () =>
		wave
			.animate([{ opacity: START_ALPHA }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' })
			.finished.then(
				() => wave.remove(),
				() => wave.remove()
			);
	host.addEventListener('pointerup', release);
	host.addEventListener('pointercancel', release);
	host.addEventListener('pointerleave', release);
}

/** Svelte action; see the file comment. */
export function ripple(node: HTMLElement, options: RippleOptions = {}) {
	let current = options;
	const onDown = (e: PointerEvent) => {
		const target = e.target;
		if (!(target instanceof Element)) return;
		const host = current.delegate ? target.closest<HTMLElement>(current.delegate) : node;
		if (!host || !node.contains(host)) return;
		press(host, e, current.center === true);
	};
	node.addEventListener('pointerdown', onDown, { passive: true });
	return {
		update(next: RippleOptions = {}) {
			current = next;
		},
		destroy() {
			node.removeEventListener('pointerdown', onDown);
		}
	};
}
