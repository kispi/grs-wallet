import { expect, test } from 'vitest';
import { groupAddress } from './groupAddress.js';

test('groups by four and keeps a short tail', () => {
	expect(groupAddress('abcdefghij')).toEqual(['abcd', 'efgh', 'ij']);
	expect(groupAddress('abcdefgh')).toEqual(['abcd', 'efgh']);
	expect(groupAddress('')).toEqual([]);
});

test('joining the groups restores the address', () => {
	const a = 'grs1qxyz0123456789';
	expect(groupAddress(a).join('')).toBe(a);
});
