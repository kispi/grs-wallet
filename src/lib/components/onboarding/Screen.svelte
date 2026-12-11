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
		/** Which way the screen slides in: `forward` from the right, `back` from the left. */
		direction?: 'forward' | 'back';
		children: Snippet;
		footer: Snippet;
	}

	let { title, caption, onback, onsubmit, busy = false, direction = 'forward', children, footer }: Props = $props();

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

<form class="mx-auto flex w-full max-w-md flex-1 shrink-0 flex-col px-4 {direction === 'back' ? 'animate-screen-back' : 'animate-screen-in'}" onsubmit={submit} novalidate>
	<!-- Top app bar: a round back button, nothing else. The big title below is the screen's name. -->
	<header class="flex h-16 items-center">
		{#if onback}
			<button
				type="button"
				class="-ml-2 inline-flex size-12 items-center justify-center rounded-full text-fg transition-transform duration-150 active:scale-90 disabled:opacity-45"
				aria-label={i18n.t('common.back')}
				disabled={busy}
				onclick={onback}
			>
				<svg viewBox="0 0 24 24" class="size-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
			</button>
		{/if}
	</header>
	<main class="flex flex-1 flex-col gap-5 pb-6">
		<div class="flex flex-col gap-1 px-1">
			{#if caption}
				<p class="tx-label text-accent!">{caption}</p>
			{/if}
			<h1 bind:this={heading} tabindex="-1" class="text-[1.875rem] leading-tight font-bold tracking-tight outline-none">{title}</h1>
		</div>
		{@render children()}
	</main>
	<footer class="sticky bottom-0 -mx-4 flex flex-col gap-3 bg-bg/90 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--line)] backdrop-blur-md">
		{@render footer()}
	</footer>
</form>
