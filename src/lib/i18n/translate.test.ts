import { describe, expect, test } from 'vitest';
import { hasKey, translate } from './translate.js';

describe('translate', () => {
	test('returns the dictionary text for the locale', () => {
		expect(translate('en', 'common.ok')).toBe('OK');
		expect(translate('ko', 'common.ok')).toBe('확인');
	});

	test('substitutes {name} params, every occurrence, numbers included', () => {
		expect(translate('en', 'send.available', { amount: '1.5' })).toContain('1.5');
		expect(translate('en', 'send.available', { amount: 3 })).toContain('3');
		expect(translate('en', 'send.available', { amount: '1.5', coin: 'GRS' })).not.toContain('{');
	});

	test('leaves an unknown placeholder untouched and ignores extra params', () => {
		expect(translate('en', 'send.available', { other: 'x' })).toContain('{amount}');
		expect(translate('en', 'common.ok', { other: 'x' })).toBe('OK');
	});

	test('does not interpret $ patterns in param values', () => {
		expect(translate('en', 'send.available', { amount: '$&$1' })).toContain('$&$1');
	});

	test('returns the key itself when missing', () => {
		expect(translate('en', 'no.such.key')).toBe('no.such.key');
		expect(translate('ko', 'toString')).toBe('toString');
		expect(translate('ko', '__proto__')).toBe('__proto__');
	});

	test('hasKey', () => {
		expect(hasKey('common.ok')).toBe(true);
		expect(hasKey('no.such.key')).toBe(false);
		expect(hasKey('toString')).toBe(false);
	});
});
