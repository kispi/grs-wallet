import type { Chain } from './chains.js';

/**
 * "View in explorer" links (the URL prefixes are in `chains.ts`). Only a link is opened; nothing is fetched from it.
 * Groestlcoin uses Blockbook rather than groestlsight (insight), which shows bech32 outputs as "Unparsed address".
 */
const ADDRESS = /^[0-9A-Za-z]{26,90}$/;
const TXID = /^[0-9a-f]{64}$/;

/** The explorer page of a transaction, or null unless `txid` is exactly 64 lowercase hex characters. */
export function explorerTxUrl(chain: Chain, txid: string): string | null {
	return TXID.test(txid) ? `${chain.explorer.tx}${txid}` : null;
}

/** The explorer page of an address, or null for anything that is not plain base58/bech32 characters. */
export function explorerAddressUrl(chain: Chain, address: string): string | null {
	return ADDRESS.test(address) ? `${chain.explorer.address}${address}` : null;
}
