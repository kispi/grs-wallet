import { decodeAddress, encodeAddress } from './address.js';
import { formatAmount, parseAmount } from './amount.js';

const SCHEME = 'groestlcoin:';

export function buildPaymentUri(address: string, amount?: bigint): string {
	return `${SCHEME}${address}${amount === undefined ? '' : `?amount=${formatAmount(amount)}`}`;
}

export function buildShareLink(origin: string, address: string, amount?: bigint): string {
	return `${origin.replace(/\/+$/, '')}/pay#${buildPaymentUri(address, amount)}`;
}

/**
 * Accepts a bare address, a groestlcoin: URI, or a share link (`https://…/pay#groestlcoin:…`).
 * Throws AddressError for an invalid address; an unparsable amount is dropped, not an error.
 */
export function parsePaymentText(text: string): { address: string; amount?: bigint } {
	let body = text.trim();
	const hash = body.indexOf('#');
	if (hash >= 0 && body.slice(hash + 1).toLowerCase().startsWith(SCHEME)) body = body.slice(hash + 1);
	if (body.toLowerCase().startsWith(SCHEME)) body = body.slice(SCHEME.length);

	const q = body.indexOf('?');
	const addressText = q >= 0 ? body.slice(0, q) : body;
	// Normalizes case (QR codes upper-case bech32) so callers always get the canonical form.
	const address = encodeAddress(decodeAddress(addressText).script);

	const raw = q >= 0 ? new URLSearchParams(body.slice(q + 1)).get('amount') : null;
	const amount = raw === null ? null : parseAmount(raw);
	return amount === null ? { address } : { address, amount };
}
