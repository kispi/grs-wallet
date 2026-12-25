<script lang="ts">
	import { onDestroy } from 'svelte';
	import { probeServer } from '#lib/backend/probe.js';
	import { i18n, type Locale } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import { saveServer } from '#lib/saveServer.js';
	import { withPasswordRetry } from '#lib/passwordRetry.js';
	import { prices } from '#lib/prices.svelte.js';
	import { settings, type CurrencySetting } from '#lib/settings.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import ModalMnemonic from './ModalMnemonic.svelte';

	/** Closing with `'restore'` asks the page to open the restore screen. */
	let { close }: { close: (value?: unknown) => void } = $props();

	const SOURCE_URL = 'https://github.com/kispi/grs-wallet';
	const COMMIT_URL = `${SOURCE_URL}/commit/${__APP_COMMIT_FULL__}`;
	const RELEASE_URL = `${SOURCE_URL}/releases/tag/v${__APP_VERSION__}`;
	const VERIFY_URL = `${SOURCE_URL}#verify-what-is-deployed`;
	/** The server shown and edited here is the one of the coin selected when settings were opened. */
	const chain = wallet.chain;
	$effect(() => {
		if (wallet.chain.id !== chain.id) close();
	});

	let versionOpen = $state(false);
	const LOCALES: { code: Locale; label: string }[] = [
		{ code: 'ko', label: 'settings.languageKo' },
		{ code: 'en', label: 'settings.languageEn' }
	];

	const CURRENCIES: CurrencySetting[] = ['krw', 'usd', 'off'];

	const currentServer = () => settings.customServer(chain.id) ?? chain.servers[0];
	let serverText = $state(currentServer());
	let serverError = $state('');
	let checking = $state(false);
	const changed = $derived(serverText.trim() !== currentServer());

	let alive = true;
	onDestroy(() => (alive = false));

	async function save() {
		if (checking) return;
		serverError = '';
		checking = true;
		try {
			const result = await saveServer(serverText, { probe: (url) => probeServer(chain, url), apply, alive: () => alive });
			if (result === 'invalid') serverError = i18n.error('settings.serverUrl');
			else if (result === 'unreachable') serverError = i18n.error('settings.serverUnreachable');
			else if (result === 'wrongNetwork') serverError = i18n.t('errors.settings.serverWrongNetwork', { coin: chain.ticker });
		} finally {
			checking = false;
		}
	}

	/** `null` goes back to the built-in servers. */
	function apply(url: string | null) {
		settings.setServer(chain.id, url);
		serverText = currentServer();
		wallet.reconnect(chain.id);
		toast.success(i18n.t('settings.serverSaved'));
	}

	// The built-in servers are known, so going back to them is never blocked by a probe.
	function useDefault() {
		serverError = '';
		apply(null);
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

	const rowClass = 'flex min-h-14 w-full items-center justify-between gap-3 px-4 py-2 text-left text-base font-medium transition-colors active:bg-accent-soft/50';
	const linkClass = 'inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-muted';
</script>

{#snippet chevron()}
	<svg viewBox="0 0 24 24" class="size-5 shrink-0 text-muted" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
{/snippet}

<div class="flex flex-col gap-6">
	<h2 data-modal-title class="text-2xl font-bold tracking-tight">{i18n.t('settings.title')}</h2>

	<div class="flex flex-col gap-2">
		<span class="tx-label px-1">{i18n.t('settings.language')}</span>
		<Segmented
			label={i18n.t('settings.language')}
			options={LOCALES.map((l) => ({ value: l.code, label: i18n.t(l.label) }))}
			value={i18n.locale}
			onselect={(code) => i18n.setLocale(code)}
		/>
	</div>

	<div class="flex flex-col gap-2">
		<span class="tx-label px-1">{i18n.t('settings.currency')}</span>
		<Segmented
			label={i18n.t('settings.currency')}
			options={CURRENCIES.map((c) => ({ value: c, label: i18n.t(`settings.currency.${c}`) }))}
			value={settings.currency}
			onselect={(c) => {
				settings.currency = c;
				void prices.refresh();
			}}
		/>
	</div>

	<form
		class="flex flex-col gap-1"
		onsubmit={(e) => {
			e.preventDefault();
			if (changed && !checking) void save();
		}}
	>
		<Field
			label={i18n.t('settings.server', { coin: chain.ticker })}
			bind:value={serverText}
			error={serverError}
			hint={`${i18n.t('settings.serverHint')}\n${i18n.t('settings.serverPrivacy')}`}
			inputmode="url"
			autocomplete="off"
			autocapitalize="none"
			spellcheck={false}
			placeholder={chain.servers[0]}
			mono
			oninput={() => (serverError = '')}
		/>
		<div class="flex flex-col gap-2">
			<Button type="submit" variant="secondary" loading={checking} disabled={!changed || checking}>
				{i18n.t('settings.save')}
			</Button>
			{#if settings.customServer(chain.id) !== null || serverText !== chain.servers[0]}
				<Button variant="ghost" disabled={checking} onclick={useDefault}>{i18n.t('settings.serverDefault')}</Button>
			{/if}
		</div>
	</form>

	<div class="flex flex-col divide-y divide-line/60 overflow-hidden rounded-2xl bg-card shadow-card">
		<button type="button" class={rowClass} onclick={showMnemonic}>
			{i18n.t('settings.showMnemonic')}{@render chevron()}
		</button>
		<button type="button" class={rowClass} onclick={() => close('restore')}>
			{i18n.t('settings.restoreOther')}{@render chevron()}
		</button>
	</div>

	<div class="flex flex-col gap-2">
		<Button variant="danger" onclick={deleteWallet}>{i18n.t('settings.deleteWallet')}</Button>
		<Button variant="ghost" onclick={() => close()}>{i18n.t('common.close')}</Button>
	</div>

	<div class="num flex flex-col items-center gap-0.5 text-sm tracking-normal text-muted">
		<button type="button" class={linkClass} aria-expanded={versionOpen} onclick={() => (versionOpen = !versionOpen)}>
			{i18n.t('settings.version')} v{__APP_VERSION__} · {__APP_COMMIT__}
		</button>
		{#if versionOpen}
			<a class={linkClass} href={COMMIT_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.versionCommit')}</a>
			<a class={linkClass} href={RELEASE_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.versionRelease')}</a>
			<a class={linkClass} href={VERIFY_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.versionVerify')}</a>
		{/if}
		<a class={linkClass} href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{i18n.t('settings.source')}</a>
	</div>
</div>
