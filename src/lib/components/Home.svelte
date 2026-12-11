<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import type { HistoryItem } from '#lib/wallet/discover.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import { rowView } from '#lib/components/historyRow.js';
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

<div class="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col px-5">
	<header class="flex min-h-16 shrink-0 items-center justify-between gap-3">
		<p class="text-base text-muted" role="status">
			{#if wallet.connection === 'connecting'}
				{i18n.t('home.connecting')}
			{:else if wallet.connection === 'offline'}
				{i18n.t('home.offline')}
			{:else if wallet.syncError}
				{i18n.t('home.syncFailed')}
				<button type="button" class="inline-flex min-h-11 items-center px-2 font-medium text-accent underline" onclick={() => void wallet.refresh().catch(() => {})}>{i18n.t('common.retry')}</button>
			{/if}
		</p>
		<button
			type="button"
			class="-mr-3 inline-flex size-12 shrink-0 items-center justify-center rounded-xl text-muted active:bg-line/60"
			aria-label={i18n.t('home.settings')}
			onclick={onsettings}
		>
			<svg viewBox="0 0 24 24" class="size-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
				<path d="M10.4 4.6 L10.8 2.1 L13.2 2.1 L13.6 4.6 L16.1 5.6 L18.2 4.1 L19.9 5.8 L18.4 7.9 L19.4 10.4 L21.9 10.8 L21.9 13.2 L19.4 13.6 L18.4 16.1 L19.9 18.2 L18.2 19.9 L16.1 18.4 L13.6 19.4 L13.2 21.9 L10.8 21.9 L10.4 19.4 L7.9 18.4 L5.8 19.9 L4.1 18.2 L5.6 16.1 L4.6 13.6 L2.1 13.2 L2.1 10.8 L4.6 10.4 L5.6 7.9 L4.1 5.8 L5.8 4.1 L7.9 5.6Z" />
				<circle cx="12" cy="12" r="3" />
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

	<main class="relative min-h-0 flex-1 overflow-y-auto" aria-label={i18n.t('home.history')}>
		{#if history.length === 0}
			<p class="px-4 py-8 text-center text-lg text-muted">{i18n.t('home.historyEmpty')}</p>
		{:else}
			<ul class="flex flex-col">
				{#each history as item (item.txid)}
					{@const view = rowView(item)}
					<li>
						<button
							type="button"
							class="flex min-h-16 w-full items-center gap-4 rounded-xl px-2 text-left active:bg-line/60"
							onclick={() => detail(item)}
						>
							<span
								class="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xl {view.direction ===
								'in'
									? 'bg-accent-soft text-success'
									: 'bg-line/60 text-muted'}"
								aria-hidden="true">{view.direction === 'in' ? '↓' : view.direction === 'out' ? '↑' : '·'}</span
							>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="text-lg font-semibold tabular-nums {view.direction === 'in' ? 'text-success' : ''}">
									{#if view.direction !== 'none'}<span class="sr-only"
											>{view.direction === 'in' ? i18n.t('home.received') : i18n.t('home.sent')}
										</span>{/if}{view.sign}{i18n.amount(item.delta)} GRS
								</span>
								{#if view.status.kind === 'pending'}
									<span class="text-base text-muted">{i18n.t('home.pending')}</span>
								{:else if view.status.time !== null}
									<span class="text-base text-muted">{i18n.dateTime(view.status.time)}</span>
								{/if}
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</main>

	<footer class="flex shrink-0 gap-3 bg-bg pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
		<Button class="min-w-0 flex-1 basis-0" onclick={receive}>{i18n.t('home.receive')}</Button>
		<Button class="min-w-0 flex-1 basis-0" onclick={onsend}>{i18n.t('home.send')}</Button>
	</footer>
</div>
