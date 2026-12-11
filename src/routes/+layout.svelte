<script lang="ts">
	import '../app.css';
	import ModalProvider from '#lib/components/ModalProvider.svelte';
	import ToastProvider from '#lib/components/ToastProvider.svelte';
	import UpdateBanner from '#lib/components/UpdateBanner.svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { pwaUpdate } from '#lib/pwaUpdate.svelte.js';
	import { RIPPLE_TARGETS, ripple } from '#lib/ui/ripple.js';
	import { onMount } from 'svelte';

	let { children } = $props();

	onMount(() => {
		void pwaUpdate.watch();
	});

	// Screen readers pick the voice, and browsers the fonts, from the page language.
	$effect(() => {
		document.documentElement.lang = i18n.locale;
	});
</script>

<!--
	The update banner and the page share the viewport: the page gets what the banner leaves, so Home's bottom buttons
	stay on screen. Screens taller than that scroll inside `data-scroll-root`.
-->
<!--
	One press ripple for every button and link in the app, sheets and toasts included (they are siblings of the page, so
	the wrapper has no box of its own). The page keeps clear of the status bar and the side notches.
-->
<div style="display: contents" use:ripple={{ delegate: RIPPLE_TARGETS }}>
	<div class="flex h-dvh flex-col pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
		<UpdateBanner />
		<div data-scroll-root class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
			{@render children()}
		</div>
	</div>
	<ModalProvider />
	<ToastProvider />
</div>
