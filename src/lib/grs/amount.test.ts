import { CHAINS } from '../chains.js';
import { describe, expect, it } from 'vitest';
import { formatAmount, formatAmountGrouped, groupDigits, parseAmount as parseAmountOn } from './amount.js';

const GRS = CHAINS.grs;
const parseAmount = (text: string) => parseAmountOn(GRS, text);

describe('parseAmount', () => {
	it.each([
		['1.5', 150000000n],
		['0.00000001', 1n],
		['.5', 50000000n],
		[' 2 ', 200000000n],
		['1', 100000000n],
		['12.34567890', 1234567890n],
		['1.', 100000000n],
		['105000000', 10_500_000_000_000_000n]
	])('parses %j', (text, sats) => {
		expect(parseAmount(text)).toBe(sats);
	});

	it.each(['1,5', '1e3', '-1', '+1', '', ' ', '.', '0.000000001', 'abc', '1.2.3', '0', '0.0', '1 000', '105000000.00000001', '105000001', '99999999999999999999'])(
		'rejects %j',
		(text) => {
			expect(parseAmount(text)).toBeNull();
		}
	);
});

describe('formatAmount', () => {
	it.each([
		[150000000n, '1.5'],
		[1n, '0.00000001'],
		[100000000n, '1'],
		[0n, '0'],
		[123456789012n, '1234.56789012']
	])('formats %s', (sats, text) => {
		expect(formatAmount(sats)).toBe(text);
	});

	it('round-trips with parseAmount', () => {
		for (const x of ['1.5', '0.00000001', '21000000', '0.1', '99.99999999']) {
			expect(formatAmount(parseAmount(x)!)).toBe(x);
		}
	});
});

describe('groupDigits', () => {
	it.each([
		['0', '0'],
		['999', '999'],
		['1000', '1,000'],
		['1234567', '1,234,567'],
		['1000000', '1,000,000'],
		['0.5', '0.5'],
		['1234567.89012345', '1,234,567.89012345'],
		['1234.56789012', '1,234.56789012'],
		['12345.', '12,345.'],
		['.5', '.5'],
		['-1234.5', '-1,234.5'],
		['+1234.5', '+1,234.5'],
		['0.12345678', '0.12345678'],
		['', ''],
		['…', '…']
	])('groups %j as %j', (text, grouped) => {
		expect(groupDigits(text)).toBe(grouped);
	});

	it('never touches the fraction', () => {
		expect(groupDigits('1.12345678')).toBe('1.12345678');
		expect(groupDigits('1000.00001000')).toBe('1,000.00001000');
	});
});

describe('formatAmountGrouped', () => {
	it.each([
		[0n, '0'],
		[99900000000n, '999'],
		[100000000000n, '1,000'],
		[123456700000001n, '1,234,567.00000001'],
		[10_500_000_000_000_000n, '105,000,000'],
		[10_499_999_999_999_999n, '104,999,999.99999999'],
		[-123456789012n, '-1,234.56789012'],
		[-50000000n, '-0.5']
	])('formats %s as %j', (sats, text) => {
		expect(formatAmountGrouped(sats)).toBe(text);
	});

	it('leaves formatAmount plain for maths, URIs and the clipboard', () => {
		expect(formatAmount(123456700000001n)).toBe('1234567.00000001');
	});
});
