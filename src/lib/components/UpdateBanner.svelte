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
		class="flex shrink-0 items-center gap-3 border-b border-line-strong/70 bg-accent-soft px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 text-base font-medium"
	>
		<span class="min-w-0 flex-1">{pwaUpdate.commit ? i18n.t('pwa.updateReadyCommit', { commit: pwaUpdate.commit }) : i18n.t('pwa.updateReady')}</span>
		<Button class="w-auto! shrink-0 px-4! max-[600px]:min-h-11!" disabled={busy || pwaUpdate.state === 'reloading'} onclick={() => pwaUpdate.reload()}>
			{i18n.t('pwa.reload')}
		</Button>
	</div>
{/if}
