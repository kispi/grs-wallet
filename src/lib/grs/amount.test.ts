import { describe, expect, it } from 'vitest';
import { formatAmount, parseAmount } from './amount.js';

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
