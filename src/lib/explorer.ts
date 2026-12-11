/** Block explorer used for "view in explorer" links. Only a link is opened; nothing is fetched from it. */
export const EXPLORER_ORIGIN = 'https://groestlsight.groestlcoin.org';

const TXID = /^[0-9a-f]{64}$/;

/** The explorer page of a transaction, or null unless `txid` is exactly 64 lowercase hex characters. */
export function explorerTxUrl(txid: string): string | null {
	return TXID.test(txid) ? `${EXPLORER_ORIGIN}/tx/${txid}` : null;
}
