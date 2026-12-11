<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import { restoreRequest } from '#lib/restoreRequest.svelte.js';

	let {
		title,
		message,
		close
	}: { title?: string; message?: string; close: (value?: unknown) => void } = $props();

	let value = $state('');
	let visible = $state(false);
	let forgotOpen = $state(false);

	/** Leaves this prompt; the page then closes the other sheets and opens the restore flow (which asks before replacing). */
	function restoreWithWords() {
		restoreRequest.request();
		close();
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (value) close(value);
	}
</script>

<form class="flex flex-col gap-4" onsubmit={submit}>
	<div class="flex flex-col gap-2">
		<h2 data-modal-title class="text-2xl font-bold tracking-tight">{title ?? i18n.t('modal.passwordTitle')}</h2>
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
				class="tx-label -mr-2 inline-flex min-h-11 items-center rounded-lg px-3 text-accent!"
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
	<div class="flex flex-col items-center gap-2">
		<button
			type="button"
			class="inline-flex min-h-11 items-center rounded-full px-4 text-base font-medium text-muted"
			aria-expanded={forgotOpen}
			onclick={() => (forgotOpen = !forgotOpen)}
		>
			{i18n.t('modal.passwordForgot')}
		</button>
		{#if forgotOpen}
			<p class="text-base">{i18n.t('modal.passwordForgotBody')}</p>
			<Button variant="secondary" onclick={restoreWithWords}>{i18n.t('modal.passwordForgotAction')}</Button>
			<p class="text-sm text-muted">{i18n.t('modal.passwordForgotNote')}</p>
		{/if}
	</div>
</form>
