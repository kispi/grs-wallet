<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { modal } from '#lib/modal.svelte.js';
	import type { HistoryItem } from '#lib/wallet/discover.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import { arrivedTotal, countUpValue, detectIncoming, type SeenTxids } from '#lib/components/celebrate.js';
	import { rowView } from '#lib/components/historyRow.js';
	import ModalReceive from '#lib/components/modals/ModalReceive.svelte';
	import ModalTxDetail from '#lib/components/modals/ModalTxDetail.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import MarkHalo from '#lib/components/ui/MarkHalo.svelte';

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
	const balanceText = $derived(i18n.amount(balance));

	// The balance counts to its new value (visual only; the real number sits in a screen-reader node next to it).
	const COUNT_MS = 700;
	const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
	let shown = $state(untrack(() => balance));
	const shownText = $derived(i18n.amount(shown));
	let frame = 0;
	$effect(() => {
		const target = balance;
		untrack(() => {
			cancelAnimationFrame(frame);
			const from = shown;
			if (from === target || reducedMotion()) {
				shown = target;
				return;
			}
			const startedAt = performance.now();
			const step = (now: number) => {
				const t = (now - startedAt) / COUNT_MS;
				shown = countUpValue(from, target, t);
				if (t < 1) frame = requestAnimationFrame(step);
			};
			frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	});

	// New incoming transactions after the session's first sync: one combined celebration, however many arrive.
	let seen: SeenTxids = null;
	let celebration = $state(0);
	let arrivedIds = $state.raw<ReadonlySet<string>>(new Set());
	let arrivedTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const result = detectIncoming(seen, { synced: wallet.synced, history: wallet.snapshot?.history ?? null });
		seen = result.next;
		if (result.arrived.length === 0) return;
		untrack(() => {
			celebration++;
			arrivedIds = new Set(result.arrived.map((h) => h.txid));
			clearTimeout(arrivedTimer);
			arrivedTimer = setTimeout(() => (arrivedIds = new Set()), 2200);
			toast.success(`${i18n.t('home.received')} +${i18n.amount(arrivedTotal(result.arrived))} GRS`);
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
		<span
			class="mr-2.5 -ml-0.5 size-2 shrink-0 rounded-full {wallet.connection === 'connecting'
				? 'animate-dot-pulse bg-warning'
				: wallet.connection === 'offline'
					? 'bg-danger'
					: 'bg-accent shadow-[0_0_10px_var(--accent)]'}"
			aria-hidden="true"
		></span>
		<p class="num mr-auto text-sm tracking-normal text-muted" role="status">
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
			class="-mr-3 inline-flex size-12 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:text-accent active:bg-accent-soft active:text-accent"
			aria-label={i18n.t('home.settings')}
			onclick={onsettings}
		>
			<svg viewBox="0 0 24 24" class="size-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
				<path d="M10.4 4.6 L10.8 2.1 L13.2 2.1 L13.6 4.6 L16.1 5.6 L18.2 4.1 L19.9 5.8 L18.4 7.9 L19.4 10.4 L21.9 10.8 L21.9 13.2 L19.4 13.6 L18.4 16.1 L19.9 18.2 L18.2 19.9 L16.1 18.4 L13.6 19.4 L13.2 21.9 L10.8 21.9 L10.4 19.4 L7.9 18.4 L5.8 19.9 L4.1 18.2 L5.6 16.1 L4.6 13.6 L2.1 13.2 L2.1 10.8 L4.6 10.4 L5.6 7.9 L4.1 5.8 L5.8 4.1 L7.9 5.6Z" />
				<circle cx="12" cy="12" r="3" />
			</svg>
		</button>
	</header>

	<section
		class="hud cut flex shrink-0 flex-col items-center gap-0.5 rounded-sm px-4 pt-7 pb-6 text-center"
		aria-label={i18n.t('home.balance')}
	>
		<span class="ticks absolute inset-x-4 top-3 h-1.5 opacity-60" aria-hidden="true"></span>
		{#key celebration}
			{#if celebration > 0}
				<span class="animate-light-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-[linear-gradient(100deg,transparent,color-mix(in_srgb,var(--accent)_26%,transparent),transparent)]" aria-hidden="true"></span>
			{/if}
			<MarkHalo class="mb-2 size-16 {celebration > 0 ? 'animate-halo-pulse' : ''}" ticks={false} />
		{/key}
		<div class="fit-box">
			<p class="num fit-num animate-rise-in leading-tight font-medium [text-shadow:var(--glow-text)]" style:--n={Math.max(shownText.length, balanceText.length)} data-testid="balance"><span aria-hidden="true">{shownText}</span><span class="sr-only">{balanceText}</span></p>
		</div>
		<p class="pl-[0.4em] text-sm font-semibold tracking-[0.4em] text-accent">GRS</p>
		{#if pending > 0n}
			<p class="num mt-2 text-sm tracking-normal text-muted">{i18n.t('home.receiving')} {'+' + i18n.amount(pending)} GRS</p>
		{/if}
	</section>

	<main class="relative mt-5 min-h-0 flex-1 overflow-y-auto" aria-label={i18n.t('home.history')}>
		{#if history.length === 0}
			<div class="mt-6 flex flex-col items-center gap-4 rounded-lg border border-dashed border-line-strong/60 px-4 py-9 text-center">
				<svg viewBox="0 0 48 48" class="size-12 text-accent/70" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
					<circle cx="24" cy="24" r="6" />
					<circle cx="24" cy="24" r="14" stroke-dasharray="3 5" />
					<path d="M24 3v8M24 37v8M3 24h8M37 24h8" stroke-linecap="square" />
				</svg>
				<p class="text-lg text-muted">{i18n.t('home.historyEmpty')}</p>
			</div>
		{:else}
			<ul class="flex flex-col divide-y divide-line/70">
				{#each history as item (item.txid)}
					{@const view = rowView(item)}
					<li class={arrivedIds.has(item.txid) ? 'animate-arrive-row rounded-md' : ''}>
						<button
							type="button"
							class="flex min-h-16 w-full items-center gap-4 rounded-md px-2 text-left transition-colors hover:bg-accent-soft/60 focus-visible:outline-offset-[-2px] active:bg-accent-soft"
							onclick={() => detail(item)}
						>
							<span
								class="inline-flex size-10 shrink-0 items-center justify-center rounded-md border {view.status.kind === 'pending' ? 'border-dashed' : ''} {view.direction ===
								'in'
									? 'border-success/45 bg-success/10 text-success'
									: view.direction === 'out'
										? 'border-accent/45 bg-accent-soft text-accent'
										: 'border-line-strong/60 bg-surface-2 text-muted'}"
								aria-hidden="true"
							>
								<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square">
									{#if view.direction === 'in'}
										<path d="M17 7 7 17M7 8v9h9" />
									{:else if view.direction === 'out'}
										<path d="M7 17 17 7M8 7h9v9" />
									{:else}
										<circle cx="12" cy="12" r="1.5" />
									{/if}
								</svg>
							</span>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class="fit-box block">
									<span class="num fit-num block font-medium [--fit-max:1.125rem] {view.direction === 'in' ? 'text-success' : ''}" style:--n={(view.sign + i18n.amount(item.delta)).length + 4}>
										{#if view.direction !== 'none'}<span class="sr-only"
												>{view.direction === 'in' ? i18n.t('home.received') : i18n.t('home.sent')}
											</span>{/if}{view.sign}{i18n.amount(item.delta)} GRS
									</span>
								</span>
								{#if view.status.kind === 'pending'}
									<span class="flex items-center gap-2 text-sm font-medium text-warning">
										<span class="size-1.5 animate-dot-pulse rounded-full bg-current" aria-hidden="true"></span>{i18n.t('home.pending')}
									</span>
								{:else if view.status.time !== null}
									<span class="num text-sm tracking-normal text-muted">{i18n.dateTime(view.status.time)}</span>
								{/if}
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</main>

	<footer class="flex shrink-0 gap-3 border-t border-line/70 bg-bg/80 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] backdrop-blur-md">
		<Button class="min-w-0 flex-1 basis-0" onclick={receive}>
			<svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true"><path d="M17 7 7 17M7 8v9h9" /></svg>
			{i18n.t('home.receive')}
		</Button>
		<Button variant="secondary" class="min-w-0 flex-1 basis-0" onclick={onsend}>
			<svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
			{i18n.t('home.send')}
		</Button>
	</footer>
</div>
