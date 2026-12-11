<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import { checkNewPassword } from './password.js';
	import Screen from './Screen.svelte';

	interface Props {
		caption?: string;
		submitLabel: string;
		/** True while the wallet is being created: locks the form and shows progress. */
		busy: boolean;
		/** Why creating failed, shown on this step until the next try (a toast alone is gone before it can be read). */
		error?: string;
		onback: () => void;
		onsubmit: (password: string) => void;
		direction?: 'forward' | 'back';
	}

	let { caption, submitLabel, busy, error = '', onback, onsubmit, direction = 'forward' }: Props = $props();

	let password = $state('');
	let confirm = $state('');
	let visible = $state(false);

	const problems = $derived(checkNewPassword(password, confirm));
	const ready = $derived(!problems.password && !problems.confirm && confirm !== '');
	// The length rule is in the hint from the start; it becomes an error as soon as something shorter is typed.
	const passwordError = $derived(password ? problems.password : null);
	const confirmError = $derived(confirm ? problems.confirm : null);

	function submit() {
		if (ready) onsubmit(password);
	}
</script>

{#snippet toggle()}
	<button
		type="button"
		class="tx-label -mr-2 inline-flex min-h-11 items-center rounded-lg px-3 text-accent!"
		aria-pressed={visible}
		onclick={() => (visible = !visible)}
	>
		{visible ? i18n.t('modal.passwordHide') : i18n.t('modal.passwordShow')}
	</button>
{/snippet}

<Screen title={i18n.t('onboarding.passwordTitle')} {caption} {onback} onsubmit={submit} {busy} {direction}>
	<p class="text-lg text-muted">{i18n.t('onboarding.passwordHint')}</p>
	<div class="flex flex-col">
		<Field
			label={i18n.t('onboarding.password')}
			type={visible ? 'text' : 'password'}
			autocomplete="new-password"
			autocapitalize="none"
			spellcheck={false}
			disabled={busy}
			error={passwordError ? i18n.error(passwordError) : ''}
			trailing={toggle}
			bind:value={password}
		/>
		<Field
			label={i18n.t('onboarding.passwordConfirm')}
			type={visible ? 'text' : 'password'}
			autocomplete="new-password"
			autocapitalize="none"
			spellcheck={false}
			disabled={busy}
			error={confirmError ? i18n.t(confirmError) : ''}
			bind:value={confirm}
		/>
	</div>
	<p class="text-base text-muted">{i18n.t('onboarding.passwordForgot')}</p>
	{#snippet footer()}
		{#if busy}
			<p class="text-center text-base text-muted" role="status">{i18n.t('onboarding.creating')}</p>
		{:else if error}
			<p class="rounded-2xl bg-danger/10 p-3 text-center text-base font-medium text-danger" role="alert" data-testid="create-error">{error}</p>
		{/if}
		<Button type="submit" loading={busy} disabled={!ready}>{submitLabel}</Button>
	{/snippet}
</Screen>
