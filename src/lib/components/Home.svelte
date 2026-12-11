<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import type { HistoryItem } from '#lib/wallet/discover.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import ModalReceive from '#lib/components/modals/ModalReceive.svelte';
	import ModalTxDetail from '#lib/components/modals/ModalTxDetail.svelte';
	import Button from '#lib/components/ui/Button.svelte';

	interface Props {
		/** Opens the send sheet; Task 14 supplies it. */
		onsend?: () => void;
		/** Opens settings; Task 15 supplies it. */
		onsettings?: () => void;
	}

	const noop = () => {};
	let { onsend = noop, onsettings = noop }: Props = $props();

	const snapshot = $derived(wallet.snapshot);
	const balance = $derived(snapshot?.confirmed ?? 0n);
	const pending = $derived(snapshot?.pending ?? 0n);
	const history = $derived(snapshot?.history ?? []);

	// The wallet already refreshes on every new block; coming back to the tab covers a sleeping connection.
	function onVisibility() {
		if (document.visibilityState === 'visible') void wallet.refresh().catch(() => {});
	}

	const receive = () => void modal.show(ModalReceive);
	const detail = (item: HistoryItem) => void modal.show(ModalTxDetail, { item });
</script>

<svelte:document onvisibilitychange={onVisibility} />

<div class="mx-auto flex h-dvh w-full max-w-md flex-col px-5">
	<header class="flex min-h-16 shrink-0 items-center justify-between gap-3">
		<p class="text-base text-muted" role="status">
			{#if wallet.connection === 'connecting'}
				{i18n.t('home.connecting')}
			{:else if wallet.connection === 'offline'}
				{i18n.t('home.offline')}
			{/if}
		</p>
		<button
			type="button"
			class="-mr-3 inline-flex size-12 shrink-0 items-center justify-center rounded-xl text-muted active:bg-line/60"
			aria-label={i18n.t('home.settings')}
			onclick={onsettings}
		>
			<svg viewBox="0 0 24 24" class="size-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
				<circle cx="12" cy="12" r="3" />
				<path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" />
			</svg>
		</button>
	</header>

	<section class="flex shrink-0 flex-col items-center gap-1 py-8 text-center" aria-label={i18n.t('home.balance')}>
		<p class="text-5xl font-bold tabular-nums break-all" data-testid="balance">{i18n.amount(balance)}</p>
		<p class="text-xl font-medium text-muted">GRS</p>
		{#if pending > 0n}
			<p class="mt-2 text-base text-muted">{i18n.t('home.receiving')} {'+' + i18n.amount(pending)} GRS</p>
		{/if}
	</section>

	<main class="min-h-0 flex-1 overflow-y-auto" aria-label={i18n.t('home.history')}>
		{#if history.length === 0}
			<p class="px-4 py-8 text-center text-lg text-muted">{i18n.t('home.historyEmpty')}</p>
		{:else}
			<ul class="flex flex-col">
				{#each history as item (item.txid)}
					{@const received = item.delta >= 0n}
					<li>
						<button
							type="button"
							class="flex min-h-16 w-full items-center gap-4 rounded-xl px-2 text-left active:bg-line/60"
							onclick={() => detail(item)}
						>
							<span
								class="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xl {received
									? 'bg-accent-soft text-success'
									: 'bg-line/60 text-muted'}"
								aria-hidden="true">{received ? '↓' : '↑'}</span
							>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-lg font-semibold tabular-nums {received ? 'text-success' : ''}"
									>{received ? '+' : ''}{i18n.amount(item.delta)} GRS</span
								>
								<span class="text-base text-muted"
									>{item.time !== null ? i18n.dateTime(item.time) : i18n.t('home.pending')}</span
								>
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</main>

	<footer class="flex shrink-0 gap-3 bg-bg pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
		<Button onclick={receive}>{i18n.t('home.receive')}</Button>
		<Button onclick={onsend}>{i18n.t('home.send')}</Button>
	</footer>
</div>
