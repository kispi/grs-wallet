import { AddressError, decodeAddress, encodeAddress } from './address.js';
import { formatAmount, parseAmount } from './amount.js';
import { TAPROOT_SEND } from './params.js';

const SCHEME = 'groestlcoin:';

export function buildPaymentUri(address: string, amount?: bigint): string {
	return `${SCHEME}${address}${amount === undefined ? '' : `?amount=${formatAmount(amount)}`}`;
}

export function buildShareLink(origin: string, address: string, amount?: bigint): string {
	return `${origin.replace(/\/+$/, '')}/pay#${buildPaymentUri(address, amount)}`;
}

/** Where the hosted wallet lives; share links point here when this page itself is not served over http(s). */
export const SHARE_ORIGIN = 'https://wallet.gravex.app';

/** Origin for a share link: the page's own when it is http(s), else the hosted wallet (a `file://` copy has origin "null"). */
export function shareOrigin(loc: { protocol: string; origin: string }): string {
	return loc.protocol === 'http:' || loc.protocol === 'https:' ? loc.origin : SHARE_ORIGIN;
}

const invalid = () => new AddressError('address.invalid');

/** The payment part of a share link: only an http(s) URL whose path ends in /pay may carry a fragment. */
function fragmentOfShareLink(text: string): string {
	const hash = text.indexOf('#');
	let url: URL;
	try {
		url = new URL(text.slice(0, hash));
	} catch {
		throw invalid();
	}
	if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !url.pathname.endsWith('/pay')) throw invalid();
	return text.slice(hash + 1);
}

/**
 * Accepts a bare address, a groestlcoin: URI, or a share link (`https://…/pay#groestlcoin:…`).
 * Throws AddressError for an invalid address (or a p2tr one while TAPROOT_SEND is off), any other `#`, a repeated amount, or an unknown `req-` parameter;
 * an unparsable amount is dropped, not an error.
 */
export function parsePaymentText(text: string): { address: string; amount?: bigint } {
	let body = text.trim();
	if (body.includes('#')) {
		body = fragmentOfShareLink(body);
		if (!body.toLowerCase().startsWith(SCHEME)) throw invalid();
	}
	if (body.includes('#')) throw invalid();
	if (body.toLowerCase().startsWith(SCHEME)) body = body.slice(SCHEME.length);

	const q = body.indexOf('?');
	const addressText = q >= 0 ? body.slice(0, q) : body;
	// Normalizes case (QR codes upper-case bech32) so callers always get the canonical form.
	const decoded = decodeAddress(addressText);
	if (decoded.type === 'p2tr' && !TAPROOT_SEND) throw new AddressError('address.taprootSend');
	const address = encodeAddress(decoded.script);

	let amount: bigint | null = null;
	if (q >= 0) {
		const params = new URLSearchParams(body.slice(q + 1));
		for (const key of params.keys()) if (key.toLowerCase().startsWith('req-')) throw invalid();
		const amounts = params.getAll('amount');
		if (amounts.length > 1) throw invalid();
		if (amounts.length === 1) amount = parseAmount(amounts[0]);
	}
	return amount === null ? { address } : { address, amount };
}
