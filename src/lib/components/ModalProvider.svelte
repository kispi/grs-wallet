<script module lang="ts">
	const FOCUSABLE =
		'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

	/** Elements of the open dialogs, by modal id, so the key handler can trap focus in the top one. */
	const dialogs = new Map<string, HTMLElement>();

	function focusables(root: HTMLElement): HTMLElement[] {
		return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[inert]'));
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
		(node.querySelector<HTMLElement>('[data-autofocus]') ?? focusables(node)[0] ?? node).focus();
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
	import { mayDismiss, modal, shouldCloseSheet } from '#lib/modal.svelte.js';
	import { createModalHistory } from '#lib/modalHistory.js';

	const top = $derived(modal.stack.at(-1));

	// One history entry for the whole layer. SvelteKit ignores pops between entries that carry the same
	// history index, so the entry is a native push of the current state (pushState from $app/navigation is
	// async and would reintroduce races).
	const history_ = createModalHistory({
		push: () => history.pushState(history.state, ''),
		back: () => history.back(),
		schedule: (fn) => {
			const t = setTimeout(fn, 0);
			return () => clearTimeout(t);
		}
	});

	$effect(() => {
		history_.onStackChange(modal.stack.length);
	});

	// Before Kit pushes its entry: cancel a queued back so it cannot pop from the new page onto the old
	// layer entry. `complete` settles on success, failure and abort, so a cancelled navigation cannot
	// leave the layer waiting forever.
	beforeNavigate((nav) => {
		if (nav.willUnload) return;
		history_.onNavigating();
		const settle = () => {
			history_.onNavigated();
			history_.onStackChange(modal.stack.length);
		};
		nav.complete.then(settle, settle);
	});

	// A real navigation leaves the layer entry behind the new page. (`enter` is the initial mount.)
	afterNavigate((nav) => {
		if (nav.type === 'enter') return;
		history_.onNavigated();
		history_.onStackChange(modal.stack.length);
	});

	function onPopState() {
		if (history_.onPop() !== 'close-top') return;
		if (top && !mayDismiss('back', top)) {
			// Locked: keep the modal and put the layer's history entry back, so Back has nothing left to undo.
			history_.onStackChange(modal.stack.length);
			return;
		}
		top?.resolve(undefined);
	}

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

	// Bottom-sheet drag on the handle.
	let drag = $state<{ id: string; startY: number; dy: number } | null>(null);

	function dragStart(e: PointerEvent, id: string) {
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		drag = { id, startY: e.clientY, dy: 0 };
	}
	function dragMove(e: PointerEvent) {
		if (drag) drag.dy = Math.max(0, e.clientY - drag.startY);
	}
	function dragEnd() {
		if (!drag) return;
		const { id, dy } = drag;
		drag = null;
		const entry = modal.stack.find((m) => m.id === id);
		if (entry && shouldCloseSheet(dy, entry)) modal.close(id);
	}
</script>

<svelte:window onkeydown={onKeydown} onpopstate={onPopState} />

{#each modal.stack as entry, i (entry.id)}
	{@const Body = entry.component}
	{@const isTop = i === modal.stack.length - 1}
	{@const draggable = mayDismiss('drag', entry)}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" inert={!isTop}>
		<button
			type="button"
			tabindex="-1"
			aria-hidden="true"
			class="absolute inset-0 animate-fade-in cursor-default bg-scrim backdrop-blur-[3px]"
			onclick={onBackdrop}
		></button>
		<div
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			use:dialog={entry.id}
			style:transform={drag?.id === entry.id ? `translateY(${drag.dy}px)` : undefined}
			style:transition={drag?.id === entry.id ? 'none' : undefined}
			class="relative flex max-h-[90dvh] w-full animate-sheet-up flex-col overflow-y-auto rounded-t-[1.25rem] bg-surface ring-1 ring-line-strong/70 ring-inset shadow-[var(--sheet-shadow)] outline-none transition-transform sm:max-w-md sm:animate-pop-in sm:rounded-xl"
		>
			<!-- Sheet grab handle; hidden on wider screens where the modal is a centred card. -->
			<div
				class="flex shrink-0 touch-none justify-center pt-3 pb-1 sm:hidden"
				onpointerdown={draggable ? (e) => dragStart(e, entry.id) : undefined}
				onpointermove={draggable ? dragMove : undefined}
				onpointerup={draggable ? dragEnd : undefined}
				onpointercancel={draggable ? dragEnd : undefined}
				aria-hidden="true"
			>
				<span class="h-[3px] w-10 rounded-full bg-line-strong"></span>
			</div>
			<div class="p-6 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-6 sm:pb-6">
				<Body {...entry.props} close={entry.resolve} setLocked={(v: boolean) => modal.setLocked(entry.id, v)} />
			</div>
		</div>
	</div>
{/each}
