<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { keypadPress } from '#lib/components/modals/sendForm.js';
	import type { Chain } from '#lib/chains.js';

	let { chain, value = $bindable(''), onpress }: { chain: Chain; value?: string; onpress?: () => void } = $props();

	const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'] as const;
</script>

<div class="grid grid-cols-3 gap-1 max-[700px]:gap-0.5">
	{#each KEYS as key (key)}
		<button
			type="button"
			data-haptic
			class="num min-h-12 rounded-lg text-[1.75rem] font-medium touch-manipulation transition-[background-color,transform] duration-100 select-none max-[600px]:min-h-11 [@media(min-height:760px)]:min-h-14 active:scale-95 active:bg-accent-soft"
			aria-label={key === 'back' ? i18n.t('common.delete') : undefined}
			onclick={() => {
				value = keypadPress(chain, value, key);
				onpress?.();
			}}
		>
			{#if key === 'back'}
				<svg viewBox="0 0 24 24" class="mx-auto size-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
					<path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z" />
					<path d="m12.5 9.5 5 5m0-5-5 5" />
				</svg>
			{:else}
				{key}
			{/if}
		</button>
	{/each}
</div>
