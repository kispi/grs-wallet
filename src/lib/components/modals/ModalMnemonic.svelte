<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import MnemonicGrid from '#lib/components/ui/MnemonicGrid.svelte';

	let { mnemonic, close }: { mnemonic: string; close: (value?: unknown) => void } = $props();

	// The words live only here. They are never copied, logged or kept after the sheet closes.
	let words = $state(untrack(() => mnemonic.split(' ')));

	onDestroy(() => {
		words = [];
	});
</script>

<div class="flex flex-col gap-5">
	<h2 data-modal-title class="text-2xl font-bold">{i18n.t('onboarding.mnemonicTitle')}</h2>
	<div class="flex flex-col gap-2 text-lg">
		<p class="font-semibold">{i18n.t('settings.mnemonicWarning')}</p>
		<p>{i18n.t('onboarding.mnemonicNever')}</p>
	</div>
	<MnemonicGrid {words} />
	<Button data-autofocus onclick={() => close()}>{i18n.t('common.close')}</Button>
</div>
