<script lang="ts">
	import Button from '#lib/components/ui/Button.svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import { pwaUpdate } from '#lib/pwaUpdate.svelte.js';

	// A send in progress locks its modal; reloading then could interrupt the payment.
	const busy = $derived(modal.stack.some((m) => m.locked));
</script>

{#if pwaUpdate.state !== 'idle'}
	<div
		role="status"
		class="mx-3 mt-2 flex shrink-0 items-center gap-3 rounded-2xl bg-accent-soft py-2 pr-2 pl-4 text-base font-medium shadow-card"
	>
		<span class="min-w-0 flex-1">{pwaUpdate.commit ? i18n.t('pwa.updateReadyCommit', { commit: pwaUpdate.commit }) : i18n.t('pwa.updateReady')}</span>
		<Button class="w-auto! min-h-12! shrink-0 rounded-xl! px-4!" disabled={busy || pwaUpdate.state === 'reloading'} onclick={() => pwaUpdate.reload()}>
			{i18n.t('pwa.reload')}
		</Button>
	</div>
{/if}
