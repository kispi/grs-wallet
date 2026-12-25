import { CHAIN_IDS, CHAINS, type Chain } from '../chains.js';
import { AddressError, decodeAddress, encodeAddress } from './address.js';
import { formatAmount, parseAmount } from './amount.js';

export function buildPaymentUri(chain: Chain, address: string, amount?: bigint): string {
	return `${chain.uriScheme}:${address}${amount === undefined ? '' : `?amount=${formatAmount(amount)}`}`;
}

export function buildShareLink(chain: Chain, origin: string, address: string, amount?: bigint): string {
	return `${origin.replace(/\/+$/, '')}/pay#${buildPaymentUri(chain, address, amount)}`;
}

/** The coin whose URI scheme starts `text`, or null when it starts with none of them. */
export function schemeChain(text: string): Chain | null {
	const lower = text.toLowerCase();
	const id = CHAIN_IDS.find((c) => lower.startsWith(`${CHAINS[c].uriScheme}:`));
	return id ? CHAINS[id] : null;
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
 * Accepts a bare address, a BIP21 URI of `chain`, or a share link (`https://…/pay#<scheme>:…`).
 * Throws AddressError for an invalid address (or a p2tr one while the chain does not send to taproot), a URI of
 * another coin (`address.network`), any other `#`, a repeated amount, or an unknown `req-` parameter; an unparsable
 * amount is dropped, not an error.
 */
export function parsePaymentText(chain: Chain, text: string): { address: string; amount?: bigint } {
	let body = text.trim();
	if (body.includes('#')) {
		body = fragmentOfShareLink(body);
		if (!schemeChain(body)) throw invalid();
	}
	if (body.includes('#')) throw invalid();
	const scheme = schemeChain(body);
	if (scheme) {
		// Never reinterpreted: a payment meant for one coin must not be paid in another.
		if (scheme.id !== chain.id) throw new AddressError('address.network');
		body = body.slice(scheme.uriScheme.length + 1);
	}

	const q = body.indexOf('?');
	const addressText = q >= 0 ? body.slice(0, q) : body;
	// Normalizes case (QR codes upper-case bech32) so callers always get the canonical form.
	const decoded = decodeAddress(chain, addressText);
	if (decoded.type === 'p2tr' && !chain.taprootSend) throw new AddressError('address.taprootSend');
	const address = encodeAddress(chain, decoded.script);

	let amount: bigint | null = null;
	if (q >= 0) {
		const params = new URLSearchParams(body.slice(q + 1));
		for (const key of params.keys()) if (key.toLowerCase().startsWith('req-')) throw invalid();
		const amounts = params.getAll('amount');
		if (amounts.length > 1) throw invalid();
		if (amounts.length === 1) amount = parseAmount(chain, amounts[0]);
	}
	return amount === null ? { address } : { address, amount };
}
