<script lang="ts">
	import { onDestroy } from 'svelte';
	import { DEFAULT_SERVER } from '#lib/backend/types.js';
	import { probeServer } from '#lib/backend/probe.js';
	import { i18n, type Locale } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import { saveServer } from '#lib/saveServer.js';
	import { withPasswordRetry } from '#lib/passwordRetry.js';
	import { settings } from '#lib/settings.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import ModalMnemonic from './ModalMnemonic.svelte';

	/** Closing with `'restore'` asks the page to open the restore screen. */
	let { close }: { close: (value?: unknown) => void } = $props();

	const SOURCE_URL = 'https://github.com/kispi/grs-wallet';
	const COMMIT_URL = `${SOURCE_URL}/commit/${__APP_COMMIT_FULL__}`;
	const RELEASE_URL = `${SOURCE_URL}/releases/tag/v${__APP_VERSION__}`;
	const VERIFY_URL = `${SOURCE_URL}#verify-what-is-deployed`;
	let versionOpen = $state(false);
	const LOCALES: { code: Locale; label: string }[] = [
		{ code: 'ko', label: 'settings.languageKo' },
		{ code: 'en', label: 'settings.languageEn' }
	];

	let serverText = $state(settings.serverUrl);
	let serverError = $state('');
	let checking = $state(false);
	const changed = $derived(serverText.trim() !== settings.serverUrl);

	let alive = true;
	onDestroy(() => (alive = false));

	async function save() {
		if (checking) return;
		serverError = '';
		checking = true;
		try {
			const result = await saveServer(serverText, { probe: probeServer, apply, alive: () => alive });
			if (result === 'invalid') serverError = i18n.error('settings.serverUrl');
			else if (result === 'unreachable') serverError = i18n.error('settings.serverUnreachable');
			else if (result === 'wrongNetwork') serverError = i18n.error('settings.serverWrongNetwork');
		} finally {
			checking = false;
		}
	}

	function apply(url: string) {
		settings.serverUrl = url;
		serverText = url;
		wallet.reconnect();
		toast.success(i18n.t('settings.serverSaved'));
	}

	// The built-in server is known, so going back to it is never blocked by a probe.
	function useDefault() {
		serverError = '';
		apply(DEFAULT_SERVER);
	}

	async function showMnemonic() {
		try {
			// A wrong password asks again in the same sheet instead of dropping the person back here.
			const mnemonic = await withPasswordRetry(
				(message) => modal.password({ message }),
				(password) => wallet.revealMnemonic(password),
				i18n.t('settings.mnemonicPassword'),
				(e) => i18n.error(e)
			);
			if (mnemonic === null) return;
			await modal.show(ModalMnemonic, { mnemonic }, { preventCloseOnClickBackdrop: true, preventCloseOnEscape: true });
		} catch (e) {
			toast.error(i18n.error(e));
		}
	}

	async function deleteWallet() {
		const pending = (await wallet.hasPendingSend()) ? `\n\n${i18n.t('settings.pendingSend')}` : '';
		const ok = await modal.confirm({
			danger: true,
			title: i18n.t('settings.deleteTitle'),
			message: `${i18n.t('settings.deleteWarning')}\n\n${i18n.t('settings.deleteLost')}${pending}`,
			confirmText: i18n.t('settings.deleteConfirm'),
			phrase: i18n.t('settings.deletePhrase'),
			phrasePrompt: i18n.t('settings.deletePhrasePrompt', { phrase: i18n.t('settings.deletePhrase') })
		});
		if (!ok) return;
		try {
			const done = await withPasswordRetry(
				(message) => modal.password({ message }),
				async (password) => (await wallet.wipe(password), true),
				i18n.t('settings.deletePassword'),
				(e) => i18n.error(e)
			);
			if (done) close();
		} catch (e) {
			toast.error(i18n.error(e));
		}
	}

	const rowClass = 'flex min-h-14 w-full items-center justify-between gap-3 border-b border-line px-2 py-2 text-left text-lg font-medium transition-colors first:border-t hover:bg-accent-soft/60 active:bg-accent-soft';
</script>

<div class="flex flex-col gap-6">
	<h2 data-modal-title class="text-2xl font-bold tracking-tight">{i18n.t('settings.title')}</h2>

	<div role="group" aria-label={i18n.t('settings.language')} class="flex flex-col gap-2">
		<span class="tx-label">{i18n.t('settings.language')}</span>
		<div class="flex gap-2">
			{#each LOCALES as l (l.code)}
				<button
					type="button"
					aria-pressed={i18n.locale === l.code}
					class="min-h-12 flex-1 rounded-lg border px-2 text-base font-semibold {i18n.locale === l.code
						? 'border-accent bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--accent)]'
						: 'border-line bg-surface-2 text-muted'}"
					onclick={() => i18n.setLocale(l.code)}
				>
					{i18n.t(l.label)}
				</button>
			{/each}
		</div>
	</div>

	<form
		class="flex flex-col gap-1"
		onsubmit={(e) => {
			e.preventDefault();
			if (changed && !checking) void save();
		}}
	>
		<Field
			label={i18n.t('settings.server')}
			bind:value={serverText}
			error={serverError}
			hint={`${i18n.t('settings.serverHint')}\n${i18n.t('settings.serverPrivacy')}`}
			inputmode="url"
			autocomplete="off"
			autocapitalize="none"
			spellcheck={false}
			placeholder={DEFAULT_SERVER}
			oninput={() => (serverError = '')}
		/>
		<div class="flex flex-col gap-2">
			<Button type="submit" variant="secondary" loading={checking} disabled={!changed || checking}>
				{i18n.t('settings.save')}
			</Button>
			{#if settings.serverUrl !== DEFAULT_SERVER || serverText !== DEFAULT_SERVER}
				<Button variant="ghost" disabled={checking} onclick={useDefault}>{i18n.t('settings.serverDefault')}</Button>
			{/if}
		</div>
	</form>

	<div class="flex flex-col">
		<button type="button" class={rowClass} onclick={showMnemonic}>
			{i18n.t('settings.showMnemonic')}<span class="text-accent" aria-hidden="true">›</span>
		</button>
		<button type="button" class={rowClass} onclick={() => close('restore')}>
			{i18n.t('settings.restoreOther')}<span class="text-accent" aria-hidden="true">›</span>
		</button>
	</div>

	<Button variant="ghost" onclick={() => close()}>{i18n.t('common.close')}</Button>

	<Button variant="danger" onclick={deleteWallet}>{i18n.t('settings.deleteWallet')}</Button>

	<div class="num flex flex-col items-center gap-1 text-sm tracking-normal text-muted">
		<button type="button" class="inline-flex min-h-11 items-center underline" aria-expanded={versionOpen} onclick={() => (versionOpen = !versionOpen)}>
			{i18n.t('settings.version')} v{__APP_VERSION__} · {__APP_COMMIT__}
		</button>
		{#if versionOpen}
			<a class="inline-flex min-h-11 items-center underline" href={COMMIT_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.versionCommit')}</a>
			<a class="inline-flex min-h-11 items-center underline" href={RELEASE_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.versionRelease')}</a>
			<a class="inline-flex min-h-11 items-center underline" href={VERIFY_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.versionVerify')}</a>
		{/if}
		<a class="inline-flex min-h-11 items-center underline" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.source')}</a>
	</div>
</div>
