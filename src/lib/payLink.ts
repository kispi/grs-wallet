import { CHAINS, type ChainId } from '#lib/chains.js';
import { buildPaymentUri, parsePaymentText, schemeChain } from '#lib/grs/uri.js';

const KEY = 'grs-wallet-pay';

export interface Payment {
	/** The coin the link's scheme names; the app switches to it before opening the send sheet. */
	coin: ChainId;
	address: string;
	amount?: bigint;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function parseUri(text: string): Payment | null {
	const chain = schemeChain(text);
	return chain && { coin: chain.id, ...parsePaymentText(chain, text) };
}

/** The payment inside a `/pay#<scheme>:…` fragment, or null when it is missing or invalid. */
export function readPayHash(hash: string, onInvalid?: (error: unknown) => void): Payment | null {
	let text = hash.replace(/^#/, '');
	try {
		text = decodeURIComponent(text);
	} catch {
		// Keep the raw text; parsePaymentText decides.
	}
	try {
		return parseUri(text);
	} catch (e) {
		onInvalid?.(e);
		return null;
	}
}

function sessionStore(): Store | undefined {
	try {
		return globalThis.sessionStorage;
	} catch {
		return undefined;
	}
}

/**
 * Keeps a payment link until the wallet is ready to show it. Only the payment URI is stored (an address and an
 * amount, nothing secret). Returns false when the browser refuses to store it.
 */
export function stashPayment(p: Payment, store: Store | undefined = sessionStore()): boolean {
	if (!store) return false;
	try {
		store.setItem(KEY, buildPaymentUri(CHAINS[p.coin], p.address, p.amount));
		return true;
	} catch {
		return false;
	}
}

/** Reads and clears the stashed payment. The text is validated again: storage is not a trusted source. */
export function takePayment(store: Store | undefined = sessionStore()): Payment | null {
	if (!store) return null;
	try {
		const raw = store.getItem(KEY);
		store.removeItem(KEY);
		return raw ? parseUri(raw) : null;
	} catch {
		return null;
	}
}
