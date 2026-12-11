<script lang="ts">
	import '../app.css';
	import ModalProvider from '#lib/components/ModalProvider.svelte';
	import ToastProvider from '#lib/components/ToastProvider.svelte';

	let { children } = $props();
</script>

{@render children()}
<ModalProvider />
<ToastProvider />
