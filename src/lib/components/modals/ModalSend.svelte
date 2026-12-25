<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { backStack } from '#lib/backStack.js';
	import { i18n } from '#lib/i18n.svelte.js';
	import { parseAmount } from '#lib/grs/amount.js';
	import { prices } from '#lib/prices.svelte.js';
	import { explorerTxUrl } from '#lib/explorer.js';
	import { groupDigits } from '#lib/grs/amount.js';
	import { parsePaymentText } from '#lib/grs/uri.js';
	import { modal } from '#lib/modal.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import type { Payment } from '#lib/payLink.js';
	import type { ChainId } from '#lib/chains.js';
	import type { Draft } from '#lib/wallet/send.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import Keypad from '#lib/components/ui/Keypad.svelte';
	import QrScanner from '#lib/components/ui/QrScanner.svelte';
	import SentBurst from '#lib/components/ui/SentBurst.svelte';
	import { groupAddress } from './groupAddress.js';
	import {
		createPreparer,
		feeWarnings,
		entryStep,
		isSyncing,
		keyFromEvent,
		keypadPress,
		sendFailureOutcome,
		shortAddress,
		validateSendForm,
		type SendStep
	} from './sendForm.js';

	let {
		initial,
		close,
		setLocked
	}: { initial?: Payment; close: (value?: unknown) => void; setLocked: (locked: boolean) => void } = $props();

	/** The coin this sheet pays in, fixed for as long as it is open. */
	const chain = wallet.chain;
	const coinMatches = (id: ChainId) => id === chain.id;

	/** Shorter action buttons on short screens, so the whole amount step fits without scrolling. */
	const SHORT = 'max-[760px]:min-h-12! max-[600px]:min-h-11!';
	const PREPARE_DELAY_MS = 300;
	/** How long a bad QR code stays on screen before the camera looks again. */
	const RESCAN_DELAY_MS = 1500;

	const start = untrack(() => (initial ? entryStep(initial) : null));

	let step = $state<SendStep>(start?.step ?? 'recipient');
	/** Canonical destination address, set once a payment text has been understood. */
	let address = $state(untrack(() => initial?.address ?? ''));
	let amountText = $state(start?.amountText ?? '');
	let isMax = $state(false);
	let feeRateText = $state('');
	let advancedOpen = $state(false);
	/** Move on to the confirm step as soon as the first draft is ready (the payment came with an amount). */
	let autoAdvance = $state(start?.autoAdvance ?? false);

	// Recipient step.
	let typedAddress = $state('');
	let manualOpen = $state(false);
	let cameraError = $state('');
	/** The clipboard could not be read, so the manual box is open with a hint to paste into it. */
	let pasteHint = $state(false);
	let recipientError = $state('');
	let scanKey = $state(0);
	let rescanTimer: ReturnType<typeof setTimeout> | undefined;

	// Amount step.
	let draft = $state.raw<Draft | null>(null);
	let preparing = $state(false);
	let prepareError = $state('');
	/** Carried over from the confirm step (e.g. the wallet changed) until the person edits the amount. */
	let notice = $state('');

	// Confirm step.
	let sending = $state(false);
	let sendError = $state('');
	/** Set once the broadcast was accepted: the sheet then shows the success state instead of a step. */
	let sent = $state<{ txid: string; amount: bigint; destination: string } | null>(null);

	/** False once the sheet is gone; an outcome that arrives then is shown in an alert instead of being lost. */
	let alive = true;
	onDestroy(() => {
		alive = false;
		clearTimeout(rescanTimer);
	});

	let titleEl = $state<HTMLElement>();
	let stepMounted = false;
	// Each step is a new screen: move focus to its title so screen readers announce it.
	$effect(() => {
		void step;
		void sent;
		if (!stepMounted) {
			stepMounted = true; // the sheet's first step is focused by the modal layer
			return;
		}
		void tick().then(() => titleEl?.focus());
	});

	const form = $derived(validateSendForm({ chain, addressText: address, amountText, isMax, feeRateText }));
	const connected = $derived(wallet.connection === 'connected');
	const syncing = $derived(isSyncing(wallet));
	/** The first sync of this session failed while the connection is fine: say so and offer a retry. */
	const syncFailed = $derived(!wallet.synced && wallet.connection === 'connected' && !!wallet.syncError);
	const retrySync = () => void wallet.refresh().catch(() => {});
	const canNext = $derived(draft !== null && connected && !preparing);
	/** Zero or empty is just "not typed yet"; only a real but unusable number is an error. */
	const amountError = $derived(form.errors.amount && /[1-9]/.test(amountText) ? i18n.error(form.errors.amount) : '');
	const warnings = $derived(draft ? feeWarnings({ chain, amount: draft.amount, fee: draft.fee, feeRate: form.feeRate }) : []);
	/** What the amount line shows: grouped in threes for reading; `amountText` itself stays plain for parsing. */
	/** What the typed (or whole) amount is worth; nothing for an amount that is not one yet. */
	const amountWorth = $derived.by(() => {
		const sats = isMax ? (draft?.amount ?? null) : parseAmount(chain, amountText);
		return sats === null ? null : prices.worth(chain.id, sats);
	});
	const shownAmount = $derived(isMax ? (draft ? i18n.amount(draft.amount) : '…') : groupDigits(amountText || '0'));
	const available = $derived(i18n.amount(wallet.snapshot?.confirmed ?? 0n));

	// The selected coin can change under an open sheet (a payment link): close rather than carry on in another coin.
	$effect(() => {
		if (!coinMatches(wallet.chain.id) && !sending && sent === null) untrack(() => close());
	});

	function accept(text: string): boolean {
		let parsed: { address: string; amount?: bigint };
		try {
			parsed = parsePaymentText(chain, text);
		} catch (e) {
			recipientError = i18n.error(e);
			return false;
		}
		recipientError = '';
		const next = entryStep(parsed);
		address = parsed.address;
		amountText = next.amountText;
		isMax = false;
		autoAdvance = next.autoAdvance;
		step = next.step;
		return true;
	}

	function onscan(text: string) {
		if (accept(text)) return;
		// Let the person read the message, then point the camera again.
		rescanTimer = setTimeout(() => scanKey++, RESCAN_DELAY_MS);
	}

	async function paste() {
		let text: string;
		try {
			text = await navigator.clipboard.readText();
		} catch {
			// Many browsers refuse a script reading the clipboard: let the person paste into the box instead.
			manualOpen = true;
			recipientError = '';
			pasteHint = true;
			return;
		}
		accept(text);
	}

	// Typing an address moves on by itself once it is complete and valid; errors wait for Enter.
	$effect(() => {
		const text = typedAddress.trim();
		if (!text) return;
		untrack(() => {
			try {
				parsePaymentText(chain, text);
			} catch {
				return;
			}
			accept(text);
		});
	});

	function submitTyped(e: SubmitEvent) {
		e.preventDefault();
		accept(typedAddress);
	}

	function changeRecipient() {
		draft = null;
		step = 'recipient';
	}

	/** One step back inside the sheet (the on-screen buttons and the system Back run this). Not while sending. */
	function stepBack(): boolean | void {
		if (sending) return false;
		if (step === 'confirm') step = 'amount';
		else if (step === 'amount') changeRecipient();
	}

	// Past the first step, Back goes a step back; on the first step the sheet's own consumer closes it.
	// Once the payment is out there is nothing to step back into: Back, the handle and Done all close the sheet.
	const stepped = $derived(step !== 'recipient' && sent === null);
	$effect(() => {
		if (stepped) return backStack.push({ onBack: stepBack });
	});

	function edited() {
		autoAdvance = false;
		notice = '';
	}

	function press(key: string) {
		isMax = false;
		amountText = keypadPress(chain, amountText, key);
		edited();
	}

	function toggleMax() {
		isMax = !isMax;
		if (isMax) amountText = '';
		edited();
	}

	function onKeydown(e: KeyboardEvent) {
		if (step !== 'amount') return;
		const t = e.target;
		if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
		const key = keyFromEvent(e);
		if (key === null) return;
		e.preventDefault();
		press(key);
	}

	const preparer = createPreparer<
		{ destination: string; amount: bigint | 'max'; feeRate: number | undefined },
		Draft
	>({
		delayMs: PREPARE_DELAY_MS,
		prepare: (input) => wallet.prepareSend(input),
		onBusy: (busy) => (preparing = busy),
		onResult: (d) => {
			draft = d;
			if (autoAdvance) {
				autoAdvance = false;
				step = 'confirm';
			}
		},
		onError: (e) => {
			prepareError = i18n.error(e);
			autoAdvance = false;
		}
	});

	// Prepare the payment whenever the amount step's inputs settle; the result drives errors, fee and "Next".
	$effect(() => {
		if (step !== 'amount') return;
		const { destination, amount, feeRate, errors } = form;
		if (!coinMatches(wallet.chain.id)) {
			preparer.cancel();
			return;
		}
		// A new connection state or snapshot (e.g. the first sync finishing) must prepare again.
		void wallet.connection;
		void wallet.snapshot;
		const synced = wallet.synced;
		draft = null;
		prepareError = '';
		if (!synced) {
			preparer.cancel(); // the wallet cannot prepare yet; the status line says so, and this re-runs once it can
			return;
		}
		if (errors.address || errors.amount || errors.feeRate || destination === undefined || amount === undefined) {
			preparer.cancel();
			return;
		}
		preparer.request({ destination, amount, feeRate });
		return () => preparer.cancel();
	});

	const codeOf = (e: unknown): string =>
		typeof (e as { code?: unknown } | null)?.code === 'string' ? (e as { code: string }).code : '';

	function failureText(e: unknown): string {
		const detail = (e as { detail?: unknown } | null)?.detail;
		return codeOf(e) === 'backend.rejected' && typeof detail === 'string' && detail
			? `${i18n.error(e)}: ${detail}`
			: i18n.error(e);
	}

	async function submit() {
		const current = draft;
		if (!current || sending) return;
		sending = true;
		setLocked(true); // Escape, Back and drag must not close the sheet while the outcome is unknown
		sendError = '';
		let message: string | undefined;
		/** Shows a failure in the sheet, or in an alert when the sheet is already gone. */
		const report = (text: string) => {
			if (alive) sendError = text;
			else void modal.alert(text);
		};
		try {
			for (;;) {
				const password = await modal.password({ message });
				if (password === null) return;
				try {
					const txid = await wallet.send(current, password);
					if (alive) {
						sent = { txid, amount: current.amount, destination: current.destination };
						try {
							navigator.vibrate?.([14, 50, 26]);
						} catch {
							// Haptics are a nicety; a browser that refuses is fine.
						}
					} else {
						toast.success(i18n.t('send.done'));
						close();
					}
					return;
				} catch (e) {
					const outcome = sendFailureOutcome(codeOf(e));
					if (outcome === 'retry-password') {
						message = i18n.error(e);
						continue;
					}
					if (outcome === 'amount') {
						if (alive) {
							notice = i18n.error(e);
							step = 'amount';
						} else void modal.alert(i18n.error(e));
					} else if (outcome === 'close') {
						close();
						void modal.alert(i18n.error(e));
					} else {
						report(failureText(e));
					}
					return;
				}
			}
		} finally {
			sending = false;
			setLocked(false);
		}
	}
</script>

<svelte:window onkeydown={onKeydown} />

<div class="flex flex-col gap-1 [@media(min-height:601px)]:gap-1.5 [@media(min-height:700px)]:gap-3 [@media(min-height:760px)]:gap-4">
	{#if sent}
		{@const explorerUrl = explorerTxUrl(chain, sent.txid)}
		<div class="flex flex-col items-center gap-3 text-center" data-testid="sent">
			<SentBurst coin={chain.id} />
			<h2 data-modal-title bind:this={titleEl} tabindex="-1" class="animate-rise-in text-2xl font-bold tracking-tight outline-none" style="animation-delay: 0.45s">{i18n.t('send.done')}</h2>
			<div class="fit-box animate-rise-in" style="animation-delay: 0.55s">
				<p class="num fit-num font-medium [--fit-max:1.875rem] [text-shadow:var(--glow-text)]" style:--n={i18n.amount(sent.amount).length + 4} data-testid="sent-amount">{i18n.amount(sent.amount)} {chain.ticker}</p>
			</div>
			<p class="animate-rise-in font-mono text-base text-muted" style="animation-delay: 0.65s" data-testid="sent-to">{shortAddress(sent.destination)}</p>
		</div>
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
		<Button onclick={() => close()}>{i18n.t('common.ok')}</Button>
	{:else if step === 'recipient'}
		<h2 data-modal-title bind:this={titleEl} tabindex="-1" class="text-2xl font-bold tracking-tight outline-none">{i18n.t('send.title')}</h2>

		{#if cameraError}
			<p class="rounded-2xl bg-card p-4 text-base text-muted shadow-card" role="status">{i18n.error(cameraError)}</p>
		{:else}
			{#key scanKey}
				<QrScanner {onscan} onerror={(code) => ((cameraError = code), (manualOpen = true))} />
			{/key}
			<p class="text-center text-base text-muted">{i18n.t('send.scanHint')}</p>
		{/if}

		{#if !manualOpen}
			<p class="min-h-6 text-base text-danger" role="alert">{recipientError}</p>
		{/if}

		<Button variant="secondary" onclick={paste}>{i18n.t('common.paste')}</Button>

		{#if manualOpen}
			<form onsubmit={submitTyped}>
				<Field
					label={i18n.t('send.enterAddress')}
					bind:value={typedAddress}
					error={recipientError}
					hint={pasteHint ? i18n.t('send.pasteHint') : ''}
					autocomplete="off"
					autocapitalize="none"
					spellcheck={false}
					mono
				/>
			</form>
		{:else}
			<Button variant="ghost" onclick={() => (manualOpen = true)}>{i18n.t('send.enterAddress')}</Button>
		{/if}

		<Button variant="ghost" onclick={() => close()}>{i18n.t('common.cancel')}</Button>
	{:else if step === 'amount'}
		<div class="flex items-center justify-between gap-3">
			<h2 data-modal-title bind:this={titleEl} tabindex="-1" class="shrink-0 text-2xl font-bold tracking-tight whitespace-nowrap outline-none">{i18n.t('send.amount')}</h2>
			<button
				type="button"
				class="-mr-2 flex min-h-12 items-center gap-2 rounded-lg px-3 text-base text-muted max-[600px]:min-h-11 max-[360px]:text-sm"
				onclick={changeRecipient}
			>
				<span class="font-mono" data-testid="short-address">{shortAddress(address)}</span>
				<span class="font-medium whitespace-nowrap text-accent">{i18n.t('send.change')}</span>
			</button>
		</div>

		<div class="flex flex-col items-center gap-1 text-center">
			<div class="fit-box">
				<p class="num fit-num text-center leading-none font-medium [@media(min-height:601px)]:leading-tight [--fit-max:1.5rem] [text-shadow:var(--glow-text)] [@media(min-height:601px)]:[--fit-max:1.875rem] [@media(min-height:701px)]:[--fit-max:2.25rem]" style:--n={shownAmount.length} data-testid="amount" aria-live="polite" aria-atomic="true">{shownAmount}</p>
			</div>
			<p class="text-sm font-bold tracking-wider text-accent [@media(min-height:601px)]:text-base [@media(min-height:701px)]:text-lg">
				{chain.ticker}
				{#if amountWorth}<span class="num font-medium tracking-normal text-muted" data-testid="amount-worth">{amountWorth}</span>{/if}
			</p>
			<p class="text-base text-muted max-[700px]:text-sm" role="status">
				{#if draft}
					{i18n.t('send.feeApprox', { fee: i18n.amount(draft.fee), coin: chain.ticker })}
				{:else if syncFailed}
					{i18n.t('send.syncFailed')}
					<button type="button" class="ml-1 inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-accent" onclick={retrySync}>{i18n.t('common.retry')}</button>
				{:else if syncing}
					{i18n.t('send.syncing')}
				{:else if preparing}
					{i18n.t('send.preparing')}
				{:else}
					{i18n.t('send.available', { amount: available, coin: chain.ticker })}
				{/if}
			</p>
			<p class="min-h-6 text-base text-danger max-[700px]:min-h-5 max-[700px]:text-sm max-[600px]:min-h-4" role="alert">{amountError || prepareError || notice}</p>
		</div>

		<Keypad {chain} bind:value={amountText} onpress={() => ((isMax = false), edited())} />

		<div class="flex flex-col gap-2">
			<div class="grid grid-cols-2 gap-2">
				<Button variant="secondary" class={SHORT} aria-pressed={isMax} onclick={toggleMax}>{i18n.t('send.max')}</Button>
				<button
					type="button"
					class="flex min-h-12 items-center justify-center gap-2 rounded-2xl text-base font-semibold tx-btn text-muted max-[600px]:min-h-11"
					aria-expanded={advancedOpen}
					aria-controls="send-advanced"
					onclick={() => (advancedOpen = !advancedOpen)}
				>
					{i18n.t('send.advanced')}
					<span aria-hidden="true">{advancedOpen ? '−' : '+'}</span>
				</button>
			</div>
			{#if advancedOpen}
				<div id="send-advanced">
					<Field
						label={i18n.t('send.feeRate')}
						bind:value={feeRateText}
						error={form.errors.feeRate ? i18n.error(form.errors.feeRate) : ''}
						inputmode="numeric"
						autocomplete="off"
						placeholder={String(chain.fee.floor)}
					/>
				</div>
			{/if}
		</div>

		{#if !connected}
			<p class="text-base text-warning" role="status">{i18n.t('send.notConnected')}</p>
		{/if}
		<div class="grid grid-cols-[1fr_2fr] gap-2">
			<Button variant="ghost" class={SHORT} onclick={() => close()}>{i18n.t('common.cancel')}</Button>
			<Button class={SHORT} disabled={!canNext} onclick={() => (step = 'confirm')}>{i18n.t('common.next')}</Button>
		</div>
	{:else if draft}
		<h2 data-modal-title bind:this={titleEl} tabindex="-1" class="text-2xl font-bold tracking-tight outline-none">{i18n.t('send.review')}</h2>

		<dl class="flex flex-col gap-4">
			<div class="flex flex-col gap-1">
				<dt class="tx-label">{i18n.t('send.address')}</dt>
				<dd class="flex flex-wrap gap-x-2 rounded-2xl bg-card p-4 font-mono text-lg break-all shadow-card select-text" data-testid="address">
					{#each groupAddress(draft.destination) as part}<span>{part}</span>{/each}
				</dd>
			</div>
			<div class="flex flex-col gap-1">
				<dt class="tx-label">{i18n.t('send.amount')}</dt>
				<dd class="fit-box">
					<span class="num fit-num block font-medium [--fit-max:1.875rem] [text-shadow:var(--glow-text)]" style:--n={i18n.amount(draft.amount).length + 4} data-testid="confirm-amount">{i18n.amount(draft.amount)} {chain.ticker}</span>
				</dd>
				{#if prices.of(chain.id)}<dd class="num text-base text-muted">{prices.worth(chain.id, draft.amount)}</dd>{/if}
			</div>
			<div class="flex flex-wrap items-baseline justify-between gap-x-3">
				<dt class="tx-label">{i18n.t('send.fee')}</dt>
				<dd class="num text-lg" data-testid="fee">{i18n.amount(draft.fee)} {chain.ticker}</dd>
			</div>
			<div class="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-3">
				<dt class="tx-label">{i18n.t('send.total')}</dt>
				<dd class="num text-lg font-semibold" data-testid="total">{i18n.amount(draft.total)} {chain.ticker}</dd>
			</div>
		</dl>

		{#each warnings as w (w)}
			<p class="rounded-lg border border-warning p-3 text-base font-medium text-warning" role="alert" data-testid="fee-warning">{i18n.t(w)}</p>
		{/each}

		<p class="min-h-6 text-base text-danger" role="alert">{sendError}</p>

		<Button loading={sending} onclick={submit}>{i18n.t('send.confirm')}</Button>
		<Button variant="ghost" disabled={sending} onclick={stepBack}>{i18n.t('common.back')}</Button>
	{/if}
</div>
