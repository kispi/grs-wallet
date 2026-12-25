<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { copyText } from '#lib/clipboard.js';
	import { parseAmount } from '#lib/grs/amount.js';
	import type { AccountKind } from '#lib/grs/keys.js';
	import { buildPaymentUri, buildShareLink, shareOrigin } from '#lib/grs/uri.js';
	import { toast } from '#lib/toast.svelte.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import Qr from '#lib/components/ui/Qr.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';
	import { groupAddress } from './groupAddress.js';

	let { close }: { close: (value?: unknown) => void } = $props();

	/** The coin this sheet receives, fixed for as long as it is open. */
	const chain = wallet.chain;
	// A payment link can switch coins under an open sheet: close rather than show another coin's address as this one's.
	$effect(() => {
		if (wallet.chain.id !== chain.id) close();
	});

	let kind = $state<AccountKind>(chain.primaryKind);
	let optionsOpen = $state(false);
	let amountText = $state('');

	/** The last address of this sheet's coin; kept while the sheet closes after a coin switch. */
	let lastAddress = '';
	const address = $derived.by(() => {
		if (wallet.chain.id === chain.id) lastAddress = wallet.receiveAddress(kind);
		return lastAddress;
	});
	const parsed = $derived(amountText.trim() === '' ? null : parseAmount(chain, amountText));
	const amountError = $derived(amountText.trim() !== '' && parsed === null ? i18n.error('send.amount') : '');
	/** A typed amount that does not parse: nothing may be copied or shared until it is fixed or cleared. */
	const blocked = $derived(amountError !== '');
	const amount = $derived(parsed ?? undefined);
	const uri = $derived(buildPaymentUri(chain, address, amount));

	async function copyAddress() {
		if (await copyText(address)) toast.success(i18n.t('receive.addressCopied'));
		else toast.error(i18n.t('common.copyFailed'));
	}

	async function share() {
		const url = buildShareLink(chain, shareOrigin(location), address, amount);
		if (typeof navigator.share === 'function') {
			try {
				await navigator.share({ url });
				return;
			} catch (e) {
				// Dismissing the share sheet is not an error; anything else falls back to copying the link.
				if (e instanceof DOMException && e.name === 'AbortError') return;
			}
		}
		if (await copyText(url)) toast.success(i18n.t('receive.linkCopied'));
		else toast.error(i18n.t('common.copyFailed'));
	}
</script>

<div class="flex flex-col gap-5">
	<h2 data-modal-title class="text-2xl font-bold tracking-tight">{i18n.t('receive.title')}</h2>

	<button
		type="button"
		class="mx-auto block w-full max-w-64 rounded-3xl transition-[opacity,transform] active:scale-[0.98] disabled:opacity-30"
		disabled={blocked}
		onclick={copyAddress}
	>
		<Qr text={uri} label={i18n.t('receive.qr')} mark={chain.id} />
	</button>

	{#if blocked}
		<p class="text-center text-base text-danger" data-testid="amount-error">{amountError}</p>
	{:else if amount !== undefined}
		<p class="text-center num text-xl font-medium" data-testid="amount-requested">
			{i18n.t('receive.requesting', { amount: i18n.amount(amount), coin: chain.ticker })}
		</p>
	{/if}

	<button
		type="button"
		class="flex flex-col items-center gap-2 rounded-2xl bg-card px-4 py-4 shadow-card active:bg-accent-soft disabled:opacity-30"
		disabled={blocked}
		onclick={copyAddress}
	>
		<span class="flex flex-wrap justify-center gap-x-2 font-mono text-lg break-all select-all" data-testid="address">
			{#each groupAddress(address) as part}<span>{part}</span>{/each}
		</span>
		<span class="tx-label">{i18n.t('receive.tapToCopy')}</span>
	</button>

	<Button variant="secondary" disabled={blocked} onclick={share}>{i18n.t('common.share')}</Button>

	<div class="flex flex-col gap-3">
		<button
			type="button"
			class="flex min-h-12 items-center justify-between rounded-xl px-2 text-base font-semibold tx-btn text-muted"
			aria-expanded={optionsOpen}
			aria-controls="receive-options"
			onclick={() => (optionsOpen = !optionsOpen)}
		>
			{i18n.t('receive.options')}
			<span aria-hidden="true">{optionsOpen ? '−' : '+'}</span>
		</button>
		{#if optionsOpen}
			<div id="receive-options" class="flex flex-col gap-4">
				<Field
					label={i18n.t('receive.amountOptional')}
					bind:value={amountText}
					error={amountError}
					inputmode="decimal"
					autocomplete="off"
					placeholder="0.0"
				>
					{#snippet trailing()}<span class="pl-2 text-lg text-muted">{chain.ticker}</span>{/snippet}
				</Field>
				{#if chain.receiveKinds.length > 1}
					<div class="flex flex-col gap-2">
						<span class="tx-label px-1">{i18n.t('receive.format')}</span>
						<Segmented
							label={i18n.t('receive.format')}
							options={chain.receiveKinds.map((k) => ({ value: k, label: i18n.t(`receive.kind.${k}`) }))}
							value={kind}
							onselect={(k) => (kind = k)}
						/>
					</div>
				{/if}
			</div>
		{/if}
	</div>

	<Button variant="ghost" onclick={() => close()}>{i18n.t('common.close')}</Button>
</div>
