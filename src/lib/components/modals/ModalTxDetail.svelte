<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { copyText } from '#lib/clipboard.js';
	import { explorerAddressUrl, explorerTxUrl } from '#lib/explorer.js';
	import { toast } from '#lib/toast.svelte.js';
	import type { HistoryItem, HistoryOutput } from '#lib/wallet/discover.js';
	import { rowView } from '#lib/components/historyRow.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';

	let { item, close }: { item: HistoryItem; close: (value?: unknown) => void } = $props();

	/** The coin of this transaction: the one selected when the sheet was opened. */
	const chain = wallet.chain;
	$effect(() => {
		if (wallet.chain.id !== chain.id) close();
	});

	const view = $derived(rowView(item));
	const explorerUrl = $derived(explorerTxUrl(chain, item.txid));

	const sentTo = $derived(item.outputs.filter((o) => !o.own));
	const mine = $derived(item.outputs.filter((o) => o.own));

	async function copyAddress(address: string) {
		if (await copyText(address)) toast.success(i18n.t('receive.addressCopied'));
		else toast.error(i18n.t('common.copyFailed'));
	}

	async function copyId() {
		if (await copyText(item.txid)) toast.success(i18n.t('tx.idCopied'));
		else toast.error(i18n.t('common.copyFailed'));
	}
</script>

{#snippet addresses(label: string, outputs: HistoryOutput[])}
	<div class="flex flex-col gap-1">
		<dt class="tx-label">{label}</dt>
		{#each outputs as out, i (i)}
			{@const url = out.address === null ? null : explorerAddressUrl(chain, out.address)}
			<dd class="flex items-stretch overflow-hidden rounded-2xl bg-card shadow-card" data-testid={out.own ? 'tx-own-address' : 'tx-sent-address'}>
				<button
					type="button"
					class="flex min-w-0 flex-1 flex-col gap-1 p-4 text-left focus-visible:outline-offset-[-2px] active:bg-accent-soft"
					disabled={out.address === null}
					onclick={() => out.address !== null && copyAddress(out.address)}
				>
					<span class="font-mono text-sm break-all">{out.address ?? i18n.t('tx.noAddress')}</span>
					<span class="flex flex-wrap gap-x-3 text-sm text-muted">
						<span class="num">{i18n.amount(out.value)} {chain.ticker}</span>
						{#if out.own}<span class={out.held ? 'font-medium text-success' : ''}>{i18n.t(out.held ? 'tx.held' : 'tx.spent')}</span>{/if}
					</span>
				</button>
				{#if url}
					<a
						href={url}
						target="_blank"
						rel="noopener noreferrer"
						aria-label={i18n.t('tx.addressExplorer')}
						class="inline-flex w-12 shrink-0 items-center justify-center text-accent focus-visible:outline-offset-[-2px] active:bg-accent-soft"
					>
						<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></svg>
					</a>
				{/if}
			</dd>
		{/each}
	</div>
{/snippet}

<div class="flex flex-col gap-5">
	<h2 data-modal-title class="text-2xl font-bold tracking-tight">{i18n.t('tx.title')}</h2>

	<dl class="flex flex-col gap-4">
		<div class="flex flex-col gap-1">
			<dt class="tx-label">{i18n.t('tx.amount')}</dt>
			<dd class="fit-box">
				<span class="num fit-num block font-medium [--fit-max:1.875rem] {view.direction === 'in' ? 'text-success' : ''}" style:--n={(view.sign + i18n.amount(item.delta)).length + 4}>
					{view.sign}{i18n.amount(item.delta)} {chain.ticker}
				</span>
			</dd>
			{#if view.direction !== 'none'}
				<dd class="text-base font-medium {view.direction === 'in' ? 'text-success' : 'text-accent'}">{view.direction === 'in' ? i18n.t('home.received') : i18n.t('home.sent')}</dd>
			{/if}
		</div>
		{#if sentTo.length > 0}{@render addresses(i18n.t('tx.sentTo'), sentTo)}{/if}
		{#if mine.length > 0}{@render addresses(i18n.t(sentTo.length > 0 ? 'tx.change' : 'tx.myAddress'), mine)}{/if}
		<div class="flex flex-col gap-1">
			<dt class="tx-label">{i18n.t('tx.status')}</dt>
			<dd class="text-lg">
				{#if item.height > 0}
					{i18n.t('tx.confirmedIn', { height: item.height })}
					{#if item.time !== null}<span class="block text-base text-muted">{i18n.dateTime(item.time)}</span>{/if}
				{:else}
					{i18n.t('home.pending')}
				{/if}
			</dd>
		</div>
		<div class="flex flex-col gap-1">
			<dt class="tx-label">{i18n.t('tx.id')}</dt>
			<dd class="rounded-2xl bg-card p-4 font-mono text-sm break-all shadow-card select-all">{item.txid}</dd>
		</div>
	</dl>

	<div class="flex flex-col gap-3">
		<Button variant="secondary" onclick={copyId}>{i18n.t('common.copy')}</Button>
		{#if explorerUrl}
			<a
				href={explorerUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-accent-soft px-5 text-base font-semibold tx-btn text-accent transition duration-150 active:scale-[0.97]"
			>
				{i18n.t('tx.explorer')}
				<svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></svg>
			</a>
		{/if}
		<Button variant="ghost" onclick={() => close()}>{i18n.t('common.close')}</Button>
	</div>
</div>
