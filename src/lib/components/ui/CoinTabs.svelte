<script lang="ts">
	import { CHAIN_IDS, CHAINS, type ChainId } from '#lib/chains.js';
	import { i18n } from '#lib/i18n.svelte.js';
	import CoinMark from './CoinMark.svelte';

	let { value, onselect, class: extra = '' }: { value: ChainId; onselect: (coin: ChainId) => void; class?: string } = $props();
</script>

<div role="group" aria-label={i18n.t('home.coins')} class="grid shrink-0 grid-cols-4 gap-1 rounded-lg bg-surface-2 p-1 ring-1 ring-line/80 ring-inset {extra}">
	{#each CHAIN_IDS as id (id)}
		<button
			type="button"
			data-haptic
			aria-pressed={value === id}
			class="flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-md text-sm font-semibold transition-colors duration-200 {value === id
				? 'bg-card text-accent shadow-card'
				: 'text-muted'}"
			onclick={() => onselect(id)}
		>
			<CoinMark coin={id} class="size-5 shrink-0" />
			{CHAINS[id].ticker}
		</button>
	{/each}
</div>
