<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';

	let {
		title,
		message,
		close
	}: { title?: string; message: string; close: (value?: unknown) => void } = $props();
</script>

<div class="flex flex-col gap-6">
	<div class="flex flex-col gap-2">
		{#if title}
			<h2 data-modal-title class="text-2xl font-bold tracking-tight">{title}</h2>
		{/if}
		<p class="text-lg whitespace-pre-line {title ? 'text-muted' : ''}">{message}</p>
	</div>
	<Button data-autofocus onclick={() => close()}>{i18n.t('common.ok')}</Button>
</div>
