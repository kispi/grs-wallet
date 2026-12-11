<script lang="ts">
	import { onDestroy } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { normalizeMnemonic, parseMnemonic } from '#lib/grs/keys.js';
	import { modal } from '#lib/modal.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import { liveMnemonicError } from './liveMnemonic.js';
	import PasswordStep from './PasswordStep.svelte';
	import Screen from './Screen.svelte';

	let { onback, replacing = false }: { onback: () => void; /** An existing wallet will be overwritten. */ replacing?: boolean } =
		$props();

	let text = $state('');
	let step = $state<'words' | 'password'>('words');
	let busy = $state(false);

	const errorCode = $derived(liveMnemonicError(text));
	const wordCount = $derived(normalizeMnemonic(text).split(' ').filter(Boolean).length);
	const valid = $derived.by(() => {
		try {
			parseMnemonic(text);
			return true;
		} catch {
			return false;
		}
	});

	onDestroy(() => {
		text = '';
	});

	async function restore(password: string) {
		if (busy) return;
		busy = true;
		try {
			if (replacing) {
				const ok = await modal.confirm({
					danger: true,
					title: i18n.t('onboarding.replaceTitle'),
					message: i18n.t('onboarding.replaceMessage'),
					confirmText: i18n.t('onboarding.replaceConfirm')
				});
				if (!ok) {
					busy = false;
					return;
				}
			}
			await wallet.create(text, password);
			// The page switches away once the wallet is ready, which unmounts this screen.
		} catch (e) {
			toast.error(i18n.error(e));
			busy = false;
		}
	}
</script>

{#if step === 'words'}
	<Screen title={i18n.t('onboarding.restoreTitle')} {onback} onsubmit={() => valid && (step = 'password')}>
		<div class="flex flex-col gap-2">
			<label for="restore-words" class="text-base font-medium text-muted">{i18n.t('onboarding.restoreHint')}</label>
			<textarea
				id="restore-words"
				rows="5"
				class="w-full resize-none rounded-2xl border bg-surface p-4 text-lg text-fg outline-none placeholder:text-muted focus:border-accent {errorCode
					? 'border-danger'
					: 'border-line'}"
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
				<p role="alert" class="text-danger">{errorCode ? i18n.error(errorCode) : ''}</p>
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
		onback={() => (step = 'words')}
		onsubmit={restore}
	/>
{/if}
