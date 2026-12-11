<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { copyText } from '#lib/clipboard.js';
	import { toast } from '#lib/toast.svelte.js';
	import type { HistoryItem } from '#lib/wallet/discover.js';
	import Button from '#lib/components/ui/Button.svelte';

	let { item, close }: { item: HistoryItem; close: (value?: unknown) => void } = $props();

	const received = $derived(item.delta >= 0n);

	async function copyId() {
		if (await copyText(item.txid)) toast.success(i18n.t('tx.idCopied'));
		else toast.error(i18n.t('errors.unknown'));
	}
</script>

<div class="flex flex-col gap-5">
	<h2 data-modal-title class="text-2xl font-bold">{i18n.t('tx.title')}</h2>

	<dl class="flex flex-col gap-4">
		<div class="flex flex-col gap-1">
			<dt class="text-base font-medium text-muted">{i18n.t('tx.amount')}</dt>
			<dd class="text-3xl font-bold tabular-nums {received ? 'text-success' : ''}">
				{received ? '+' : ''}{i18n.amount(item.delta)} GRS
			</dd>
			<dd class="text-base text-muted">{received ? i18n.t('home.received') : i18n.t('home.sent')}</dd>
		</div>
		<div class="flex flex-col gap-1">
			<dt class="text-base font-medium text-muted">{i18n.t('tx.status')}</dt>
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
			<dt class="text-base font-medium text-muted">{i18n.t('tx.id')}</dt>
			<dd class="font-mono text-base break-all">{item.txid}</dd>
		</div>
	</dl>

	<div class="flex flex-col gap-3">
		<Button variant="secondary" onclick={copyId}>{i18n.t('common.copy')}</Button>
		<Button variant="ghost" onclick={() => close()}>{i18n.t('common.close')}</Button>
	</div>
</div>
