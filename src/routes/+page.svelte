<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import { takePayment, type Payment } from '#lib/payLink.js';
	import { toast } from '#lib/toast.svelte.js';
	import { restoreRequest } from '#lib/restoreRequest.svelte.js';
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
	/** The restore flow was entered from "forgot your password". */
	let forgot = $state(false);

	async function openSettings() {
		if ((await modal.show(ModalSettings)) === 'restore') {
			forgot = false;
			restoring = true;
		}
	}

	// A fresh onboarding after a wipe starts at the welcome screen, not wherever the last one ended. A start-up failure
	// that was repaired by restoring is over too: without this, deleting the wallet later would show it again.
	$effect(() => {
		if (wallet.phase === 'ready') {
			screen = 'welcome';
			failure = null;
		}
	});

	// "Forgot your password?" in a password prompt: leave every sheet and go to the restore flow, which asks before replacing.
	$effect(() => {
		if (!restoreRequest.requested || wallet.phase !== 'ready') return;
		untrack(() => {
			restoreRequest.take();
			modal.closeAll();
			forgot = true;
			restoring = true;
		});
	});

	/** A payment link for a coin that is not turned on yet. */
	let waiting = $state.raw<Payment | null>(null);

	// A /pay link waits here until the wallet exists (after onboarding, if need be). It selects the coin and only fills
	// the sheet in.
	$effect(() => {
		if (wallet.phase !== 'ready') return;
		untrack(() => {
			const payment = takePayment();
			if (!payment) return;
			// Never switch coins under a payment that is being sent.
			if (wallet.sending) return void toast.error(i18n.error('send.inProgress'));
			wallet.selectChain(payment.coin);
			if (wallet.enabled) openSend(payment);
			else waiting = payment;
		});
	});

	// Opens the sheet once the coin has been turned on; choosing another coin instead drops the link.
	$effect(() => {
		const payment = waiting;
		if (!payment) return;
		const selected = wallet.chain.id === payment.coin;
		if (selected && !wallet.enabled) return;
		untrack(() => {
			waiting = null;
			if (selected) openSend(payment);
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
		<main class="mx-auto flex w-full max-w-md flex-1 shrink-0 flex-col justify-center gap-6 px-5">
			<p class="text-xl" role="alert">{i18n.error(failure)}</p>
			{#if failure === 'wallet.corrupt'}
				<Button onclick={() => (screen = 'restore')}>{i18n.t('onboarding.restore')}</Button>
			{:else}
				<!-- Not corruption (e.g. storage was briefly unavailable): trying again can work. -->
				<Button onclick={() => location.reload()}>{i18n.t('common.retry')}</Button>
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
		<Restore replacing newPassword={forgot} onback={() => (restoring = false)} ondone={() => (restoring = false)} />
	{:else}
		<Home onsend={() => openSend()} onsettings={openSettings} />
	{/if}
{/if}
