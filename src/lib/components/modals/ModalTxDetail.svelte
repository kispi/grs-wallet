<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { copyText } from '#lib/clipboard.js';
	import { explorerTxUrl } from '#lib/explorer.js';
	import { toast } from '#lib/toast.svelte.js';
	import type { HistoryItem } from '#lib/wallet/discover.js';
	import { rowView } from '#lib/components/historyRow.js';
	import Button from '#lib/components/ui/Button.svelte';

	let { item, close }: { item: HistoryItem; close: (value?: unknown) => void } = $props();

	const view = $derived(rowView(item));
	const explorerUrl = $derived(explorerTxUrl(item.txid));

	async function copyId() {
		if (await copyText(item.txid)) toast.success(i18n.t('tx.idCopied'));
		else toast.error(i18n.t('common.copyFailed'));
	}
</script>

<div class="flex flex-col gap-5">
	<h2 data-modal-title class="text-2xl font-bold tracking-tight">{i18n.t('tx.title')}</h2>

	<dl class="flex flex-col gap-4">
		<div class="flex flex-col gap-1">
			<dt class="tx-label">{i18n.t('tx.amount')}</dt>
			<dd class="fit-box">
				<span class="num fit-num block font-medium [--fit-max:1.875rem] {view.direction === 'in' ? 'text-success' : ''}" style:--n={(view.sign + i18n.amount(item.delta)).length + 4}>
					{view.sign}{i18n.amount(item.delta)} GRS
				</span>
			</dd>
			{#if view.direction !== 'none'}
				<dd class="text-base font-medium {view.direction === 'in' ? 'text-success' : 'text-accent'}">{view.direction === 'in' ? i18n.t('home.received') : i18n.t('home.sent')}</dd>
			{/if}
		</div>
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
			<dd class="rounded-lg border border-line bg-surface-2 p-3 font-mono text-sm break-all select-all">{item.txid}</dd>
		</div>
	</dl>

	<div class="flex flex-col gap-3">
		<Button variant="secondary" onclick={copyId}>{i18n.t('common.copy')}</Button>
		{#if explorerUrl}
			<a
				href={explorerUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-lg border border-line-strong bg-accent-soft px-4 text-base font-bold tx-btn text-accent transition duration-150 active:scale-[0.98] active:brightness-95"
			>
				{i18n.t('tx.explorer')}
				<svg viewBox="0 0 24 24" class="size-5 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" /></svg>
			</a>
		{/if}
		<Button variant="ghost" onclick={() => close()}>{i18n.t('common.close')}</Button>
	</div>
</div>
