<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { i18n } from '#lib/i18n.svelte.js';
	import { readPayHash, stashPayment } from '#lib/payLink.js';
	import { settings } from '#lib/settings.svelte.js';
	import { toast } from '#lib/toast.svelte.js';

	// A payment link only ever pre-fills the send sheet: it is stashed, the app opens as usual, and the person
	// still sees the full address and amount and types the password. Nothing is sent from here.
	onMount(() => {
		settings.load(); // the error toast below should speak the saved language
		let message = i18n.t('errors.address.invalid');
		const payment = readPayHash(location.hash.replace(/^#\/pay(?=#)/, ''), (e) => (message = i18n.error(e)));
		if (!payment || !stashPayment(payment)) toast.error(message);
		// `resolve` keeps this working in the single-file build, which routes by hash (`#/`).
		void goto(resolve('/'), { replaceState: true });
	});
</script>
