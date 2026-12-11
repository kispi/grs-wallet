<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { keypadPress } from '#lib/components/modals/sendForm.js';

	let { value = $bindable(''), onpress }: { value?: string; onpress?: () => void } = $props();

	const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'] as const;
</script>

<div class="grid grid-cols-3 gap-1.5 max-[700px]:gap-1">
	{#each KEYS as key (key)}
		<button
			type="button"
			class="min-h-12 rounded-2xl text-2xl max-[600px]:min-h-11 [@media(min-height:760px)]:min-h-14 font-semibold active:bg-line/60"
			aria-label={key === 'back' ? i18n.t('common.delete') : undefined}
			onclick={() => {
				value = keypadPress(value, key);
				onpress?.();
			}}
		>
			{key === 'back' ? '⌫' : key}
		</button>
	{/each}
</div>
