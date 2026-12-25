import { CHAINS } from './chains.js';
import { describe, expect, it } from 'vitest';
import { explorerAddressUrl as explorerAddressUrlOn, explorerTxUrl as explorerTxUrlOn } from './explorer.js';

const GRS = CHAINS.grs;
const explorerTxUrl = (id: string) => explorerTxUrlOn(GRS, id);
const explorerAddressUrl = (address: string) => explorerAddressUrlOn(GRS, address);

const ID = 'a'.repeat(32) + '0123456789abcdef0123456789abcdef';

describe('explorerTxUrl', () => {
	it('builds the link for a valid txid', () => {
		expect(ID).toHaveLength(64);
		expect(explorerTxUrl(ID)).toBe(`https://blockbook.groestlcoin.org/tx/${ID}`);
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

describe('explorerAddressUrl', () => {
	const ADDRESS = 'grs1' + 'q'.repeat(39);
	it('links to the address page', () => {
		expect(explorerAddressUrl(ADDRESS)).toBe(`https://blockbook.groestlcoin.org/address/${ADDRESS}`);
	});
	it('refuses anything that could change the path', () => {
		expect(explorerAddressUrl('')).toBeNull();
		expect(explorerAddressUrl(`${ADDRESS}/../tx`)).toBeNull();
		expect(explorerAddressUrl(`${ADDRESS}?q=1`)).toBeNull();
	});
});
