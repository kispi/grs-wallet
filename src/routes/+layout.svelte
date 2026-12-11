<script lang="ts">
	import '../app.css';
	import ModalProvider from '#lib/components/ModalProvider.svelte';
	import ToastProvider from '#lib/components/ToastProvider.svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { watchForUpdate } from '#lib/pwaUpdate.js';
	import { toast } from '#lib/toast.svelte.js';
	import { onMount } from 'svelte';

	let { children } = $props();

	onMount(() => {
		void watchForUpdate(() => toast.info(i18n.t('pwa.updateReady')));
	});
</script>

{@render children()}
<ModalProvider />
<ToastProvider />
