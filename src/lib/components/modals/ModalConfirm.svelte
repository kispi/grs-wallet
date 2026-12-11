<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';

	let {
		title,
		message,
		confirmText,
		cancelText,
		danger = false,
		close
	}: {
		title?: string;
		message?: string;
		confirmText?: string;
		cancelText?: string;
		danger?: boolean;
		close: (value?: unknown) => void;
	} = $props();
</script>

<div class="flex flex-col gap-6">
	<div class="flex flex-col gap-2">
		{#if title}
			<h2 data-modal-title class="text-2xl font-bold">{title}</h2>
		{/if}
		{#if message}
			<p class="text-lg whitespace-pre-line text-muted">{message}</p>
		{/if}
	</div>
	<div class="flex flex-col gap-3">
		<!-- A destructive confirm starts on Cancel so a stray Enter cannot confirm it. -->
		<Button
			variant={danger ? 'danger' : 'primary'}
			data-autofocus={danger ? undefined : ''}
			onclick={() => close(true)}>{confirmText ?? i18n.t('common.confirm')}</Button
		>
		<Button
			variant={danger ? 'secondary' : 'ghost'}
			data-autofocus={danger ? '' : undefined}
			onclick={() => close(false)}>{cancelText ?? i18n.t('common.cancel')}</Button
		>
	</div>
</div>
