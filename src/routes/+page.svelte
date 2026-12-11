<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import { takePayment, type Payment } from '#lib/payLink.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Home from '#lib/components/Home.svelte';
	import ModalSend from '#lib/components/modals/ModalSend.svelte';
	import ModalSettings from '#lib/components/modals/ModalSettings.svelte';
	import Create from '#lib/components/onboarding/Create.svelte';
	import Restore from '#lib/components/onboarding/Restore.svelte';
	import Welcome from '#lib/components/onboarding/Welcome.svelte';
	import Button from '#lib/components/ui/Button.svelte';

	let screen = $state<'welcome' | 'create' | 'restore'>('welcome');
	/** Set when the saved wallet cannot be read. */
	let failure = $state<unknown>(null);

	// Closing by a tap outside would throw away a half-filled payment, so the sheet only closes on purpose.
	const openSend = (initial?: Payment) =>
		void modal.show(ModalSend, { initial }, { preventCloseOnClickBackdrop: true });

	/** Restoring another wallet over the current one, started from settings. */
	let restoring = $state(false);

	async function openSettings() {
		if ((await modal.show(ModalSettings)) === 'restore') restoring = true;
	}

	// A fresh onboarding after a wipe starts at the welcome screen, not wherever the last one ended.
	$effect(() => {
		if (wallet.phase === 'ready') screen = 'welcome';
	});

	// A /pay link waits here until the wallet exists (after onboarding, if need be). It only fills the sheet in.
	$effect(() => {
		if (wallet.phase !== 'ready') return;
		untrack(() => {
			const payment = takePayment();
			if (payment) openSend(payment);
		});
	});

	onMount(() => {
		// `init()` loads the settings first, so the stored or browser language is in place before anything shows.
		wallet.init().catch((e: unknown) => {
			failure = e instanceof Error && e.message === 'wallet.corrupt' ? 'wallet.corrupt' : e;
		});
	});
</script>

{#if failure !== null && wallet.phase !== 'ready'}
	{#if screen === 'restore'}
		<Restore replacing onback={() => (screen = 'welcome')} />
	{:else}
		<main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5">
			<p class="text-xl" role="alert">{i18n.error(failure)}</p>
			{#if failure === 'wallet.corrupt'}
				<Button onclick={() => (screen = 'restore')}>{i18n.t('onboarding.restore')}</Button>
			{/if}
		</main>
	{/if}
{:else if wallet.phase === 'empty'}
	{#if screen === 'create'}
		<Create onback={() => (screen = 'welcome')} />
	{:else if screen === 'restore'}
		<Restore onback={() => (screen = 'welcome')} />
	{:else}
		<Welcome oncreate={() => (screen = 'create')} onrestore={() => (screen = 'restore')} />
	{/if}
{:else if wallet.phase === 'ready'}
	{#if restoring}
		<Restore replacing onback={() => (restoring = false)} ondone={() => (restoring = false)} />
	{:else}
		<Home onsend={() => openSend()} onsettings={openSettings} />
	{/if}
{/if}
