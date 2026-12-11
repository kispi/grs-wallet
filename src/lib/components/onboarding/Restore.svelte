<script lang="ts">
	import { onDestroy } from 'svelte';
	import { backStack } from '#lib/backStack.js';
	import { i18n } from '#lib/i18n.svelte.js';
	import { normalizeMnemonic, parseMnemonic } from '#lib/grs/keys.js';
	import { modal } from '#lib/modal.svelte.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import { liveMnemonicError } from './liveMnemonic.js';
	import PasswordStep from './PasswordStep.svelte';
	import Screen from './Screen.svelte';

	let {
		onback,
		replacing = false,
		newPassword = false,
		ondone
	}: {
		onback: () => void;
		/** An existing wallet will be overwritten. */
		replacing?: boolean;
		/** Entered from "forgot your password": the same wallet gets a new password. */
		newPassword?: boolean;
		/** Called once the wallet is restored, for callers whose screen does not change by itself. */
		ondone?: () => void;
	} = $props();

	let text = $state('');
	let step = $state<'words' | 'password'>('words');
	/** Which way the next screen slides in. */
	let direction = $state<'forward' | 'back'>('forward');
	let busy = $state(false);
	let restoreError = $state('');
	/** Guards against a second submit while the replace confirmation is open (busy is not shown yet). */
	let submitting = false;

	const errorCode = $derived(liveMnemonicError(text));
	const wordCount = $derived(normalizeMnemonic(text).split(' ').filter(Boolean).length);
	/** A word count that is no valid phrase length is explained, though the live check stays quiet while typing. */
	const countHint = $derived(!errorCode && wordCount > 12 && ![15, 18, 21, 24].includes(wordCount) ? ('mnemonic.wordCount' as const) : null);
	const valid = $derived.by(() => {
		try {
			parseMnemonic(text);
			return true;
		} catch {
			return false;
		}
	});

	/** One step back, for the on-screen button and the system Back alike. Refused while the wallet is being created. */
	function back(): boolean | void {
		if (busy) return false;
		if (step === 'password') {
			direction = 'back';
			step = 'words';
		}
		else onback();
	}

	// Back steps through the flow instead of leaving the page.
	$effect(() => backStack.push({ onBack: back }));

	onDestroy(() => {
		text = '';
	});

	async function restore(password: string) {
		if (submitting) return;
		submitting = true;
		try {
			if (replacing) {
				const pending = (await wallet.hasPendingSend()) ? `\n\n${i18n.t('settings.pendingSend')}` : '';
				const ok = await modal.confirm({
					danger: true,
					title: i18n.t('onboarding.replaceTitle'),
					message: i18n.t('onboarding.replaceMessage') + pending,
					confirmText: i18n.t('onboarding.replaceConfirm')
				});
				if (!ok) return;
			}
			busy = true;
			restoreError = '';
			await wallet.create(text, password);
			text = '';
			// During onboarding the page switches away once the wallet is ready, which unmounts this screen.
			ondone?.();
		} catch (e) {
			restoreError = i18n.error(e);
			busy = false;
		} finally {
			submitting = false;
		}
	}
</script>

{#if step === 'words'}
	<Screen title={newPassword ? i18n.t('onboarding.restoreNewPasswordTitle') : i18n.t('onboarding.restoreTitle')} onback={back} {direction} onsubmit={() => valid && ((direction = 'forward'), (step = 'password'))}>
		<div class="flex flex-col gap-2">
			<label for="restore-words" class="tx-label px-1">{newPassword ? i18n.t('onboarding.restoreNewPasswordHint') : i18n.t('onboarding.restoreHint')}</label>
			<textarea
				id="restore-words"
				rows="5"
				class="w-full resize-none rounded-2xl border-2 bg-card p-4 font-mono text-base text-fg shadow-card outline-none placeholder:text-muted focus:border-accent {errorCode
					? 'border-danger'
					: 'border-transparent'}"
				placeholder={i18n.t('onboarding.mnemonicEnter')}
				autocomplete="off"
				autocapitalize="none"
				autocorrect="off"
				spellcheck={false}
				aria-invalid={errorCode ? true : undefined}
				aria-describedby="restore-words-info"
				bind:value={text}
			></textarea>
			<div id="restore-words-info" class="flex min-h-6 justify-between gap-3 text-base">
				<p role="alert" class="text-danger">{errorCode || countHint ? i18n.error(errorCode ?? countHint) : ''}</p>
				<p class="shrink-0 text-muted">{wordCount ? i18n.t('onboarding.wordCount', { count: wordCount }) : ''}</p>
			</div>
		</div>
		{#snippet footer()}
			<Button type="submit" disabled={!valid}>{i18n.t('common.next')}</Button>
		{/snippet}
	</Screen>
{:else}
	<PasswordStep
		submitLabel={i18n.t('onboarding.restoreButton')}
		{busy}
		error={restoreError}
		onback={back}
		{direction}
		onsubmit={restore}
	/>
{/if}
