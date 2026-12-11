import { buildPaymentUri, parsePaymentText } from '#lib/grs/uri.js';

const KEY = 'grs-wallet-pay';

export interface Payment {
	address: string;
	amount?: bigint;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The payment inside a `/pay#groestlcoin:…` fragment, or null when it is missing or invalid. */
export function readPayHash(hash: string, onInvalid?: (error: unknown) => void): Payment | null {
	let text = hash.replace(/^#/, '');
	try {
		text = decodeURIComponent(text);
	} catch {
		// Keep the raw text; parsePaymentText decides.
	}
	if (!text.toLowerCase().startsWith('groestlcoin:')) return null;
	try {
		return parsePaymentText(text);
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
		store.setItem(KEY, buildPaymentUri(p.address, p.amount));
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
		return raw ? parsePaymentText(raw) : null;
	} catch {
		return null;
	}
}
