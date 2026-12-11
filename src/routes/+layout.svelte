<script lang="ts">
	import '../app.css';
	import ModalProvider from '#lib/components/ModalProvider.svelte';
	import ToastProvider from '#lib/components/ToastProvider.svelte';
	import UpdateBanner from '#lib/components/UpdateBanner.svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { pwaUpdate } from '#lib/pwaUpdate.svelte.js';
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
<div class="flex h-dvh flex-col">
	<UpdateBanner />
	<div data-scroll-root class="flex min-h-0 flex-1 flex-col overflow-y-auto">
		{@render children()}
	</div>
</div>
<ModalProvider />
<ToastProvider />
