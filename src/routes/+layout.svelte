<script lang="ts">
	import '../app.css';
	import ModalProvider from '#lib/components/ModalProvider.svelte';
	import ToastProvider from '#lib/components/ToastProvider.svelte';
	import UpdateBanner from '#lib/components/UpdateBanner.svelte';
	import { pwaUpdate } from '#lib/pwaUpdate.svelte.js';
	import { onMount } from 'svelte';

	let { children } = $props();

	onMount(() => {
		void pwaUpdate.watch();
	});
</script>

<UpdateBanner />
{@render children()}
<ModalProvider />
<ToastProvider />
