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
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { DRAG_CLOSE_PX, modal } from '#lib/modal.svelte.js';

	const top = $derived(modal.stack.at(-1));
	const depth = $derived(page.state.modalDepth ?? 0);

	// Each open modal owns one history entry so the back button closes it instead of leaving the page.
	let pushed = 0; // entries we believe exist on top of the page's own
	let inflight = 0; // pushes whose navigation has not finished

	$effect(() => {
		const length = modal.stack.length;
		const current = depth;
		untrack(() => {
			if (length > pushed) {
				while (pushed < length) {
					pushed += 1;
					inflight += 1;
					void goto(page.url.href, {
						state: { modalDepth: pushed },
						shallow: true,
						reset: false
					}).finally(() => (inflight -= 1));
				}
			} else if (length < pushed) {
				const n = pushed - length;
				pushed = length;
				history.go(-n);
			} else if (inflight === 0 && current < pushed) {
				// The user went back (or the route changed): close what no longer has a history entry.
				pushed = current;
				while (modal.stack.length > current) modal.stack.at(-1)?.resolve(undefined);
			}
		});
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
			if (top.options.preventCloseOnEscape) return;
			e.preventDefault();
			top.resolve(undefined);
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
		if (top && !top.options.preventCloseOnClickBackdrop) top.resolve(undefined);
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
		if (dy > DRAG_CLOSE_PX) modal.close(id);
	}
</script>

<svelte:window onkeydown={onKeydown} />

{#each modal.stack as entry, i (entry.id)}
	{@const Body = entry.component}
	{@const isTop = i === modal.stack.length - 1}
	{@const draggable = !entry.options.preventCloseOnClickBackdrop}
	<div class="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" inert={!isTop}>
		<button
			type="button"
			tabindex="-1"
			aria-hidden="true"
			class="absolute inset-0 animate-fade-in cursor-default bg-scrim"
			onclick={onBackdrop}
		></button>
		<div
			role="dialog"
			aria-modal="true"
			tabindex="-1"
			use:dialog={entry.id}
			style:transform={drag?.id === entry.id ? `translateY(${drag.dy}px)` : undefined}
			style:transition={drag?.id === entry.id ? 'none' : undefined}
			class="relative flex max-h-[90dvh] w-full animate-sheet-up flex-col overflow-y-auto rounded-t-3xl bg-surface shadow-2xl outline-none transition-transform sm:max-w-md sm:animate-pop-in sm:rounded-3xl"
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
				<span class="h-1.5 w-10 rounded-full bg-line"></span>
			</div>
			<div class="p-6 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-6 sm:pb-6">
				<Body {...entry.props} close={entry.resolve} />
			</div>
		</div>
	</div>
{/each}
