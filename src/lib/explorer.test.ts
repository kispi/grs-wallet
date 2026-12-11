import { describe, expect, it } from 'vitest';
import { explorerTxUrl } from './explorer.js';

const ID = 'a'.repeat(32) + '0123456789abcdef0123456789abcdef';

describe('explorerTxUrl', () => {
	it('builds the link for a valid txid', () => {
		expect(ID).toHaveLength(64);
		expect(explorerTxUrl(ID)).toBe(`https://groestlsight.groestlcoin.org/tx/${ID}`);
	});
	it('rejects uppercase rather than rewriting it', () => {
		expect(explorerTxUrl(ID.toUpperCase())).toBeNull();
	});
	it('rejects wrong lengths and non-hex', () => {
		expect(explorerTxUrl(ID.slice(1))).toBeNull();
		expect(explorerTxUrl(ID + 'a')).toBeNull();
		expect(explorerTxUrl('g' + ID.slice(1))).toBeNull();
		expect(explorerTxUrl('')).toBeNull();
	});
	it('rejects injection attempts', () => {
		expect(explorerTxUrl('abc/../../x')).toBeNull();
		expect(explorerTxUrl(ID.slice(0, 50) + '/../../x?a=1#')).toBeNull();
		expect(explorerTxUrl(ID + '\n')).toBeNull();
	});
});
