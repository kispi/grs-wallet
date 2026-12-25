<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import type { HistoryItem } from '#lib/wallet/discover.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { arrivedTotal, countUpValue, detectIncoming, type SeenTxids } from '#lib/components/celebrate.js';
	import { prices } from '#lib/prices.svelte.js';
	import { rowView } from '#lib/components/historyRow.js';
	import ModalReceive from '#lib/components/modals/ModalReceive.svelte';
	import ModalTxDetail from '#lib/components/modals/ModalTxDetail.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import CoinMark from '#lib/components/ui/CoinMark.svelte';
	import CoinTabs from '#lib/components/ui/CoinTabs.svelte';
	import BrandMark from '#lib/components/ui/BrandMark.svelte';
	import { withPasswordRetry } from '#lib/passwordRetry.js';

	interface Props {
		/** Opens the send sheet; Task 14 supplies it. */
		onsend?: () => void;
		/** Opens settings; Task 15 supplies it. */
		onsettings?: () => void;
	}

	const noop = () => {};
	let { onsend = noop, onsettings = noop }: Props = $props();

	const coin = $derived(wallet.chain.id);
	const ticker = $derived(wallet.chain.ticker);
	const snapshot = $derived(wallet.snapshot);
	const balance = $derived(snapshot?.confirmed ?? 0n);
	const balanceText = $derived(i18n.amount(balance));

	// The balance counts to its new value (visual only; the real number sits in a screen-reader node next to it).
	const COUNT_MS = 700;
	const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	// The counted number is kept with its coin: switching coins shows the other balance at once, never a count from
	// one coin's number to another's.
	let counted = $state(untrack(() => ({ coin: wallet.chain.id, value: balance })));
	const shownText = $derived(i18n.amount(counted.coin === coin ? counted.value : balance));
	let frame = 0;
	$effect(() => {
		const target = balance;
		const id = coin;
		untrack(() => {
			cancelAnimationFrame(frame);
			const from = counted.value;
			if (counted.coin !== id || from === target || reducedMotion()) {
				counted = { coin: id, value: target };
				return;
			}
			const startedAt = performance.now();
			const step = (now: number) => {
				const t = (now - startedAt) / COUNT_MS;
				counted = { coin: id, value: countUpValue(from, target, t) };
				if (t < 1) frame = requestAnimationFrame(step);
			};
			frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	});

	// New incoming transactions after the session's first sync: one combined celebration, however many arrive.
	let seen: SeenTxids = null;
	let seenCoin = untrack(() => wallet.chain.id);
	let celebration = $state(0);
	let arrivedIds = $state.raw<ReadonlySet<string>>(new Set());
	let arrivedTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		// Another coin's history is not news: it becomes the new baseline.
		if (seenCoin !== coin) {
			seenCoin = coin;
			seen = null;
			untrack(() => {
				celebration = 0;
				arrivedIds = new Set();
			});
		}
		const result = detectIncoming(seen, { synced: wallet.synced, history: wallet.snapshot?.history ?? null });
		seen = result.next;
		if (result.arrived.length === 0) return;
		untrack(() => {
			celebration++;
			arrivedIds = new Set(result.arrived.map((h) => h.txid));
			clearTimeout(arrivedTimer);
			arrivedTimer = setTimeout(() => (arrivedIds = new Set()), 2200);
			toast.success(`${i18n.t('home.received')} +${i18n.amount(arrivedTotal(result.arrived))} ${ticker}`);
			try {
				navigator.vibrate?.([10, 40, 10]);
			} catch {
				// Haptics are optional.
			}
		});
	});
	onDestroy(() => clearTimeout(arrivedTimer));
	const pending = $derived(snapshot?.pending ?? 0n);
	const history = $derived(snapshot?.history ?? []);
	// Until the first sync of a fresh wallet there is nothing to show yet: a shimmer says so, "0" and "no transactions" would lie.
	const waiting = $derived(!wallet.synced && (wallet.connection === 'connecting' || (wallet.connection === 'connected' && !wallet.syncError)));
	const loadingBalance = $derived(waiting && snapshot === null);
	const loadingHistory = $derived(waiting && history.length === 0);

	// The wallet already refreshes on every new block; coming back to the tab covers a sleeping connection.
	function onVisibility() {
		if (document.visibilityState !== 'visible') return;
		void wallet.refresh().catch(() => {});
		void prices.refresh();
	}

	const price = $derived(prices.of(coin));
	$effect(() => {
		untrack(() => void prices.refresh());
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible') void prices.refresh();
		}, 300_000);
		return () => clearInterval(timer);
	});

	let turningOn = $state(false);
	async function turnOn() {
		turningOn = true;
		try {
			await withPasswordRetry(
				(message) => modal.password({ message }),
				(password) => wallet.enableCoins(password),
				i18n.t('coin.password'),
				(e) => i18n.error(e)
			);
		} catch (e) {
			toast.error(i18n.error(e));
		} finally {
			turningOn = false;
		}
	}

	const receive = () => void modal.show(ModalReceive);
	const detail = (item: HistoryItem) => void modal.show(ModalTxDetail, { item });
</script>

<svelte:document onvisibilitychange={onVisibility} />

<div class="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col px-4">
	<!-- Top app bar: the brand on the left with the connection state beside it, settings on the right. -->
	<header class="flex h-16 shrink-0 items-center gap-3">
		<BrandMark class="size-9 shrink-0" />
		{#if !wallet.enabled || (wallet.connection === 'connected' && !wallet.syncError)}<span class="truncate text-base font-bold tracking-tight">{i18n.t('app.name')}</span>{/if}
		<p class="flex min-w-0 items-center gap-2 text-sm text-muted" role="status">
			{#if wallet.enabled}
			<span
				class="size-2 shrink-0 rounded-full {wallet.connection === 'connecting'
					? 'animate-dot-pulse bg-warning'
					: wallet.connection === 'offline'
						? 'bg-danger'
						: 'bg-success'}"
				aria-hidden="true"
			></span>
			<span class="min-w-0 leading-tight">
				{#if wallet.connection === 'connecting'}
					{i18n.t('home.connecting')}
				{:else if wallet.connection === 'offline'}
					{i18n.t('home.offline')}
				{:else if wallet.connection === 'connected' && wallet.syncError}
					{i18n.t('home.syncFailed')}
				{/if}
			</span>
			{#if wallet.connection === 'connected' && wallet.syncError}
				<button type="button" class="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-accent" onclick={() => void wallet.refresh().catch(() => {})}>{i18n.t('common.retry')}</button>
			{/if}
			{/if}
		</p>
		<button
			type="button"
			class="ml-auto -mr-2 inline-flex size-12 shrink-0 items-center justify-center rounded-lg text-muted transition-transform duration-150 active:scale-90"
			aria-label={i18n.t('home.settings')}
			onclick={onsettings}
		>
			<svg viewBox="0 0 24 24" class="size-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
				<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
				<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
			</svg>
		</button>
	</header>

	<CoinTabs class="mb-3" value={coin} onselect={(id) => wallet.selectChain(id)} />

	{#if !wallet.enabled}
		<main class="flex min-h-0 flex-1 flex-col overflow-y-auto pb-6">
			<div class="flex flex-col items-center gap-5 rounded-2xl bg-card px-6 py-10 text-center shadow-card" data-testid="coin-off">
				<CoinMark coin={coin} class="size-16" />
				<p class="text-lg font-semibold">{i18n.t('coin.off', { coin: ticker })}</p>
				<Button loading={turningOn} onclick={turnOn}>{i18n.t('coin.turnOn', { coin: ticker })}</Button>
			</div>
		</main>
	{:else}
	<!-- The balance card. -->
	<section class="hero flex shrink-0 flex-col gap-1 rounded-3xl px-6 pt-5 pb-6 shadow-raised" aria-label={i18n.t('home.balance')}>
		{#key celebration}
			{#if celebration > 0}
				<span class="animate-light-sweep pointer-events-none absolute inset-y-0 left-0 z-10 w-1/3 bg-[linear-gradient(100deg,transparent,rgb(255_255_255/0.28),transparent)]" aria-hidden="true"></span>
			{/if}
		{/key}
		<div class="relative z-[2] flex items-center justify-between gap-3">
			<p class="text-sm font-medium text-(--hero-fg-soft)">{i18n.t('home.balance')}</p>
			<span class="rounded-lg bg-white/18 px-3 py-0.5 text-xs font-bold tracking-wider">{ticker}</span>
		</div>
		<div class="fit-box relative z-[2] mt-2">
			{#if loadingBalance}
				<div class="skeleton my-2 h-10 w-3/4 rounded-xl bg-white/20" data-testid="balance-loading" role="status" aria-label={i18n.t('home.connecting')}></div>
			{:else}
				<p class="num fit-num animate-rise-in text-left leading-tight font-semibold" style:--n={Math.max(shownText.length, balanceText.length)} data-testid="balance"><span aria-hidden="true">{shownText}</span><span class="sr-only">{balanceText}</span></p>
			{/if}
		</div>
		{#if price}
			<p class="num relative z-[2] flex flex-wrap items-baseline justify-between gap-x-3 text-sm text-(--hero-fg-soft)" data-testid="price">
				<span class="text-base font-semibold text-(--hero-fg)">{loadingBalance ? '' : prices.worth(coin, balance)}</span>
				<span>
					1 {ticker} = {prices.format(price.value)}
					{#if price.change !== null}<span class="ml-1 font-semibold" aria-label={`${i18n.t('home.change24h')} ${price.change.toFixed(1)}%`}>{price.change > 0 ? '+' : ''}{price.change.toFixed(1)}%</span>{/if}
				</span>
			</p>
		{/if}
		{#if pending > 0n}
			<p class="num relative z-[2] mt-3 inline-flex items-center gap-2 self-start rounded-lg bg-white/16 py-1 pr-3 pl-2.5 text-sm font-medium">
				<span class="size-1.5 animate-dot-pulse rounded-full bg-current" aria-hidden="true"></span>{i18n.t('home.receiving')} {'+' + i18n.amount(pending)} {ticker}
			</p>
		{/if}
	</section>

	<main class="relative mt-6 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain pb-3" aria-label={i18n.t('home.history')}>
		<h2 class="px-2 text-sm font-semibold text-muted">{i18n.t('home.history')}</h2>
		{#if loadingHistory}
			<ul class="flex flex-col divide-y divide-line/60 overflow-hidden rounded-2xl bg-card shadow-card" aria-hidden="true">
				{#each [0, 1, 2] as i (i)}
					<li class="flex h-[4.5rem] items-center gap-4 px-4">
						<span class="skeleton size-11 shrink-0 rounded-lg"></span>
						<span class="flex flex-1 flex-col gap-2">
							<span class="skeleton h-3.5 w-24"></span>
							<span class="skeleton h-3 w-32"></span>
						</span>
						<span class="skeleton h-4 w-20"></span>
					</li>
				{/each}
			</ul>
		{:else if history.length === 0}
			<div class="flex flex-col items-center gap-4 rounded-2xl bg-card px-6 py-10 text-center shadow-card">
				<span class="inline-flex size-16 items-center justify-center rounded-lg bg-accent-soft text-accent">
					<svg viewBox="0 0 24 24" class="size-8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
						<path d="M7 17 17 7M8 7h9v9" transform="rotate(180 12 12)" />
						<path d="M4 20h16" />
					</svg>
				</span>
				<p class="text-base text-muted">{i18n.t('home.historyEmpty')}</p>
			</div>
		{:else}
			<ul class="flex flex-col divide-y divide-line/60 overflow-hidden rounded-2xl bg-card shadow-card">
				{#each history as item (item.txid)}
					{@const view = rowView(item)}
					<li class={arrivedIds.has(item.txid) ? 'animate-arrive-row' : ''}>
						<button
							type="button"
							class="flex min-h-[4.5rem] w-full items-center gap-4 px-4 text-left transition-colors duration-100 focus-visible:outline-offset-[-2px] active:bg-accent-soft/50"
							onclick={() => detail(item)}
						>
							<span
								class="inline-flex size-11 shrink-0 items-center justify-center rounded-lg {view.status.kind === 'pending' ? 'ring-2 ring-warning/50 ring-inset' : ''} {view.direction ===
								'in'
									? 'bg-success/14 text-success'
									: view.direction === 'out'
										? 'bg-accent-soft text-accent'
										: 'bg-surface-2 text-muted'}"
								aria-hidden="true"
							>
								<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
									{#if view.direction === 'in'}
										<path d="M12 5v14M6 13l6 6 6-6" />
									{:else if view.direction === 'out'}
										<path d="M12 19V5M6 11l6-6 6 6" />
									{:else}
										<circle cx="12" cy="12" r="1.5" />
									{/if}
								</svg>
							</span>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="truncate text-base font-semibold">
									{view.direction === 'in' ? i18n.t('home.received') : view.direction === 'out' ? i18n.t('home.sent') : i18n.t('tx.title')}
								</span>
								{#if view.status.kind === 'pending'}
									<span class="flex items-start gap-2 text-sm leading-tight font-medium text-warning">
										<span class="mt-1.5 size-1.5 shrink-0 animate-dot-pulse rounded-full bg-current" aria-hidden="true"></span>{i18n.t('home.pending')}
									</span>
								{:else if view.status.time !== null}
									<span class="num text-sm leading-tight text-muted">{i18n.dateTime(view.status.time)}</span>
								{/if}
							</span>
							<!-- On a narrow screen the ticker goes under the amount, which leaves the date its width. -->
							<span class="num shrink-0 text-right text-base font-semibold whitespace-nowrap max-[400px]:flex max-[400px]:flex-col max-[400px]:items-end {view.direction === 'in' ? 'text-success' : ''}">
								{view.sign}{i18n.amount(item.delta)}
								<span class="text-xs font-semibold text-muted">{ticker}</span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</main>

	<footer class="-mx-4 flex shrink-0 gap-3 bg-bg/90 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--line)] backdrop-blur-md">
		<Button class="min-w-0 flex-1 basis-0" onclick={receive}>
			<svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
			{i18n.t('home.receive')}
		</Button>
		<Button variant="secondary" class="min-w-0 flex-1 basis-0" onclick={onsend}>
			<svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
			{i18n.t('home.send')}
		</Button>
	</footer>
	{/if}
</div>
