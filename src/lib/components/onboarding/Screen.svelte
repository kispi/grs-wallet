<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';

	interface Props {
		title: string;
		/** Small line above the title, e.g. the step number. */
		caption?: string;
		/** Shows a back button; leave out on the first screen. */
		onback?: () => void;
		/** Called when the form is submitted (Enter key or the primary button). */
		onsubmit?: () => void;
		/** Locks the back button while work is running. */
		busy?: boolean;
		children: Snippet;
		footer: Snippet;
	}

	let { title, caption, onback, onsubmit, busy = false, children, footer }: Props = $props();

	let heading: HTMLHeadingElement;

	// Every step is a fresh Screen: start at the top with the heading focused, so keyboard and screen-reader users keep their place.
	onMount(() => {
		heading.focus({ preventScroll: true });
		window.scrollTo(0, 0);
		heading.closest('[data-scroll-root]')?.scrollTo(0, 0);
	});

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (!busy) onsubmit?.();
	}
</script>

<form class="mx-auto flex w-full max-w-md flex-1 shrink-0 flex-col px-5" onsubmit={submit} novalidate>
	<header class="flex h-16 items-center">
		{#if onback}
			<button
				type="button"
				class="-ml-3 min-h-12 rounded-lg px-3 text-base font-semibold tx-btn text-accent disabled:opacity-50"
				disabled={busy}
				onclick={onback}
			>
				&larr; {i18n.t('common.back')}
			</button>
		{/if}
	</header>
	<main class="flex flex-1 flex-col gap-5 pb-6">
		<div class="flex flex-col gap-1">
			{#if caption}
				<p class="tx-label text-accent!">{caption}</p>
			{/if}
			<h1 bind:this={heading} tabindex="-1" class="text-3xl font-bold tracking-tight outline-none">{title}</h1>
			<span class="mt-2 h-[3px] w-10 bg-accent shadow-[0_0_12px_var(--accent)]" aria-hidden="true"></span>
		</div>
		{@render children()}
	</main>
	<footer class="sticky bottom-0 flex flex-col gap-3 border-t border-line/70 bg-bg/95 pt-3 backdrop-blur-md pb-[max(1.25rem,env(safe-area-inset-bottom))]">
		{@render footer()}
	</footer>
</form>
