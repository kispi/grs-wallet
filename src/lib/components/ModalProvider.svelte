<script module lang="ts">
	const FOCUSABLE =
		'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

	/** Elements of the open dialogs, by modal id, so the key handler can trap focus in the top one. */
	const dialogs = new Map<string, HTMLElement>();

	function focusables(root: HTMLElement): HTMLElement[] {
		return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[inert]') && el.getClientRects().length > 0);
	}

	/** Moves focus into the dialog, labels it from its title, and gives focus back to the opener on close. */
	function dialog(node: HTMLElement, id: string) {
		const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		dialogs.set(id, node);
		const title = node.querySelector<HTMLElement>('[data-modal-title]');
		if (title) {
			title.id ||= `${id}-title`;
			node.setAttribute('aria-labelledby', title.id);
		}
		(node.querySelector<HTMLElement>('[data-autofocus]') ?? focusables(node).find((el) => !el.hasAttribute('data-sheet-handle')) ?? node).focus();
		return {
			destroy() {
				dialogs.delete(id);
				if (opener?.isConnected) opener.focus();
			}
		};
	}
</script>

<script lang="ts">
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { mayDismiss, modal } from '#lib/modal.svelte.js';
	import { i18n } from '#lib/i18n.svelte.js';
	import { releaseAction, sheetOffset } from '#lib/sheetDrag.js';
	import { backStack } from '#lib/backStack.js';
	import { cubicIn } from 'svelte/easing';

	const top = $derived(modal.stack.at(-1));

	// The back stack owns one history entry for every screen, step and sheet that can go back (see backStack.ts).
	// SvelteKit ignores pops between entries that carry the same history index, so the entry is a native push of
	// the current state (pushState from $app/navigation is async and would reintroduce races).

	// Before Kit pushes its entry: cancel a queued back so it cannot pop from the new page onto the old
	// layer entry. `complete` settles on success, failure and abort, so a cancelled navigation cannot
	// leave the layer waiting forever.
	beforeNavigate((nav) => {
		if (nav.willUnload) return;
		backStack.navigating();
		nav.complete.then(backStack.navigated, backStack.navigated);
	});

	// A real navigation leaves the layer entry behind the new page. (`enter` is the initial mount.)
	afterNavigate((nav) => {
		if (nav.type === 'enter') return;
		backStack.navigated();
	});

	// Lock page scroll behind the overlay.
	$effect(() => {
		if (modal.stack.length === 0) return;
		const previous = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => (document.body.style.overflow = previous);
	});

	function onKeydown(e: KeyboardEvent) {
		if (!top) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			if (mayDismiss('escape', top)) top.resolve(undefined);
			return;
		}
		if (e.key !== 'Tab') return;
		const root = dialogs.get(top.id);
		if (!root) return;
		const items = focusables(root);
		if (items.length === 0) {
			e.preventDefault();
			root.focus();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		if (e.shiftKey && (active === first || active === root || !root.contains(active))) {
			e.preventDefault();
			last.focus();
		} else if (!e.shiftKey && (active === last || !root.contains(active))) {
			e.preventDefault();
			first.focus();
		}
	}

	function onBackdrop() {
		if (top && mayDismiss('backdrop', top)) top.resolve(undefined);
	}

	// Bottom-sheet drag: the grab strip follows the pointer; where the sheet may close, a long or fast enough
	// drag down (or a tap on the pill) folds it away through the same `resolve` as Close and the backdrop.
	const SETTLE_MS = 180;
	/** Sheets that were dragged off the screen already: they close without a second slide. */
	const draggedAway = new Set<string>();
	const wideScreen = () => matchMedia('(min-width: 640px)').matches;

	/** The sheet leaves like it came: down off the screen on a phone, a fade and shrink as a card on a wide screen. */
	function sheetOut(node: Element, { id }: { id: string }) {
		const instant = draggedAway.has(id);
		// While it leaves it must not catch a tap meant for the sheet underneath.
		const root = node.closest<HTMLElement>('[data-modal-root]');
		if (root) {
			root.inert = true;
			root.style.pointerEvents = 'none';
		}
		if (instant || reducedMotion()) return { duration: 0 };
		if (wideScreen()) return { duration: 160, css: (t: number) => `opacity: ${t}; transform: scale(${0.97 + 0.03 * t})` };
		return { duration: 260, easing: cubicIn, css: (_t: number, u: number) => `transform: translateY(${u * 100}%)` };
	}
	function scrimOut(_node: Element, { id }: { id: string }) {
		const instant = draggedAway.has(id);
		if (instant || reducedMotion()) return { duration: 0 };
		return { duration: 240, css: (t: number) => `opacity: ${t}` };
	}
	interface Drag {
		id: string;
		pointerId: number;
		startY: number;
		startT: number;
		height: number;
		maxMove: number;
		onPill: boolean;
		samples: { y: number; t: number }[];
		/** Displayed translation in px. */
		shown: number;
		settling: boolean;
	}
	let drag = $state<Drag | null>(null);

	const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	const dismissable = (id: string) => {
		const entry = modal.stack.find((m) => m.id === id);
		return !!entry && mayDismiss('drag', entry);
	};

	function dragStart(e: PointerEvent, id: string) {
		if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
		const zone = e.currentTarget as HTMLElement;
		zone.setPointerCapture(e.pointerId);
		drag = {
			id,
			pointerId: e.pointerId,
			startY: e.clientY,
			startT: e.timeStamp,
			height: zone.closest<HTMLElement>('[role=dialog]')?.offsetHeight ?? 0,
			maxMove: 0,
			onPill: (e.target as HTMLElement).closest('[data-sheet-handle]') !== null,
			samples: [{ y: e.clientY, t: e.timeStamp }],
			shown: 0,
			settling: false
		};
	}
	function dragMove(e: PointerEvent) {
		if (!drag || drag.settling || e.pointerId !== drag.pointerId) return;
		const dy = e.clientY - drag.startY;
		drag.maxMove = Math.max(drag.maxMove, Math.abs(dy));
		drag.samples = [...drag.samples, { y: e.clientY, t: e.timeStamp }].filter((s) => e.timeStamp - s.t <= 100);
		drag.shown = sheetOffset(dy, dismissable(drag.id));
	}
	/** The pointer was taken away (capture lost without an up): never leave a half drag behind. */
	function dragLost(e: PointerEvent) {
		if (drag && !drag.settling && e.pointerId === drag.pointerId) drag = null;
	}
	// The sheet closed or another one stacked on it mid-drag (Back, Escape, programmatic close): no up event will come.
	$effect(() => {
		if (drag && top?.id !== drag.id) drag = null;
	});
	function dragEnd(e: PointerEvent) {
		if (!drag || drag.settling || e.pointerId !== drag.pointerId) return;
		const d = drag;
		const dy = e.clientY - d.startY;
		const first = d.samples[0];
		const span = e.timeStamp - first.t;
		const action =
			e.type === 'pointercancel'
				? 'snap'
				: releaseAction({
						dy,
						maxMove: d.maxMove,
						durationMs: e.timeStamp - d.startT,
						velocity: span > 0 ? (e.clientY - first.y) / span : 0,
						height: d.height,
						dismissable: dismissable(d.id),
						onPill: d.onPill
					});
		settle(action === 'dismiss', d.id, d.maxMove < 8 && action === 'snap' && d.onPill);
	}
	/** Animates the rest of the way, then closes (or springs back). `nudge` shows a refused tap. */
	function settle(close: boolean, id: string, nudge = false) {
		if (!drag) return;
		const d = drag;
		const still = reducedMotion();
		if (nudge && !still) {
			d.shown = 10;
			requestAnimationFrame(() => requestAnimationFrame(() => finish()));
			d.settling = true;
			return;
		}
		finish();
		function finish() {
			if (!drag) return;
			drag.settling = !still;
			drag.shown = close ? d.height : 0;
			setTimeout(
				() => {
					drag = null;
					const entry = modal.stack.find((m) => m.id === id);
					if (close && entry && mayDismiss('drag', entry)) {
						draggedAway.add(id);
						setTimeout(() => draggedAway.delete(id), 1000);
						entry.resolve(undefined);
					}
				},
				still ? 0 : SETTLE_MS
			);
		}
	}
	/** Enter or Space on the focused handle button. */
	function handleKey(entry: (typeof modal.stack)[number]) {
		if (mayDismiss('drag', entry)) entry.resolve(undefined);
	}
</script>

<svelte:window onkeydown={onKeydown} onpopstate={() => backStack.pop()} />

{#each modal.stack as entry, i (entry.id)}
	{@const Body = entry.component}
	{@const isTop = i === modal.stack.length - 1}
	<div data-modal-root class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" inert={!isTop}>
		<button
			type="button"
			tabindex="-1"
			aria-hidden="true"
			out:scrimOut={{ id: entry.id }}
			class="absolute inset-0 animate-fade-in cursor-default bg-scrim"
			style:opacity={drag?.id === entry.id && drag.shown > 0 && drag.height > 0 ? Math.max(0, 1 - drag.shown / drag.height) : undefined}
			style:transition={drag?.id === entry.id && drag.settling ? `opacity ${SETTLE_MS}ms ease-out` : undefined}
			onclick={onBackdrop}
		></button>
		<div
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			use:dialog={entry.id}
			out:sheetOut={{ id: entry.id }}
			style:transform={drag?.id === entry.id ? `translateY(${drag.shown}px)` : undefined}
			style:transition={drag?.id === entry.id ? (drag.settling ? `transform ${SETTLE_MS}ms ease-out` : 'none') : undefined}
			class="relative flex max-h-[90dvh] w-full animate-sheet-up flex-col overflow-y-auto overscroll-contain rounded-t-[1.75rem] bg-sheet shadow-[var(--sheet-shadow)] outline-none transition-transform sm:max-w-md sm:animate-pop-in sm:rounded-3xl"
		>
			<!-- Grab strip for dragging the sheet down; hidden on wider screens where the modal is a centred card. -->
			<div
				data-sheet-strip
				class="flex min-h-11 shrink-0 touch-none items-start justify-center sm:hidden"
				onpointerdown={isTop ? (e) => dragStart(e, entry.id) : undefined}
				onpointermove={isTop ? dragMove : undefined}
				onpointerup={isTop ? dragEnd : undefined}
				onpointercancel={isTop ? dragEnd : undefined}
				onlostpointercapture={isTop ? dragLost : undefined}
				role="presentation"
			>
				<button
					type="button"
					data-sheet-handle
					aria-label={i18n.t('common.close')}
					data-no-ripple
					class="group flex h-11 w-16 items-center justify-center rounded-lg"
					onclick={(e) => e.detail === 0 && handleKey(entry)}
				>
					<span class="h-1 w-9 rounded-full bg-muted/40 transition-colors group-hover:bg-muted/70" aria-hidden="true"></span>
				</button>
			</div>
			<div class="px-5 pt-1 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6">
				<Body {...entry.props} close={entry.resolve} setLocked={(v: boolean) => modal.setLocked(entry.id, v)} />
			</div>
		</div>
	</div>
{/each}
