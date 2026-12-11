<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import { phraseMatches } from './confirmPhrase.js';

	let {
		title,
		message,
		confirmText,
		cancelText,
		danger = false,
		phrase,
		phrasePrompt,
		close
	}: {
		title?: string;
		message?: string;
		confirmText?: string;
		cancelText?: string;
		danger?: boolean;
		/** When set, the confirm button works only after this phrase is typed (for deleting things for good). */
		phrase?: string;
		/** Label of the phrase field, e.g. "Type DELETE to continue". */
		phrasePrompt?: string;
		close: (value?: unknown) => void;
	} = $props();

	let typed = $state('');
	const allowed = $derived(phrase === undefined || phraseMatches(typed, phrase));
</script>

<div class="flex flex-col gap-6">
	<div class="flex flex-col gap-2">
		{#if title}
			<h2 data-modal-title class="text-2xl font-bold tracking-tight">{title}</h2>
		{/if}
		{#if message}
			<p class="text-lg whitespace-pre-line text-muted">{message}</p>
		{/if}
	</div>
	{#if phrase !== undefined}
		<Field
			label={phrasePrompt ?? phrase}
			bind:value={typed}
			autocomplete="off"
			autocapitalize="none"
			autocorrect="off"
			spellcheck={false}
		/>
	{/if}
	<div class="flex flex-col gap-3">
		<!-- A destructive confirm starts on Cancel so a stray Enter cannot confirm it. -->
		<Button
			variant={danger ? 'danger' : 'primary'}
			data-autofocus={danger ? undefined : ''}
			disabled={!allowed}
			onclick={() => close(true)}>{confirmText ?? i18n.t('common.confirm')}</Button
		>
		<Button
			variant={danger ? 'secondary' : 'ghost'}
			data-autofocus={danger ? '' : undefined}
			onclick={() => close(false)}>{cancelText ?? i18n.t('common.cancel')}</Button
		>
	</div>
</div>
