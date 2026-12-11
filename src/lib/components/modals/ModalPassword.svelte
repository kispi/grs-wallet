<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';

	let {
		title,
		message,
		close
	}: { title?: string; message?: string; close: (value?: unknown) => void } = $props();

	let value = $state('');
	let visible = $state(false);

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (value) close(value);
	}
</script>

<form class="flex flex-col gap-4" onsubmit={submit}>
	<div class="flex flex-col gap-2">
		<h2 data-modal-title class="text-2xl font-bold">{title ?? i18n.t('modal.passwordTitle')}</h2>
		{#if message}
			<p class="text-lg text-muted">{message}</p>
		{/if}
	</div>
	<Field
		label={i18n.t('onboarding.password')}
		type={visible ? 'text' : 'password'}
		autocomplete="current-password"
		autocapitalize="none"
		spellcheck={false}
		bind:value
	>
		{#snippet trailing()}
			<button
				type="button"
				class="-mr-2 rounded-xl px-3 py-2 text-base font-medium text-accent"
				aria-pressed={visible}
				onclick={() => (visible = !visible)}
			>
				{visible ? i18n.t('modal.passwordHide') : i18n.t('modal.passwordShow')}
			</button>
		{/snippet}
	</Field>
	<div class="flex flex-col gap-3">
		<Button type="submit" disabled={!value}>{i18n.t('common.ok')}</Button>
		<Button variant="ghost" onclick={() => close()}>{i18n.t('common.cancel')}</Button>
	</div>
</form>
