import { afterEach, describe, expect, test } from 'vitest';
import { i18n } from '#lib/i18n.svelte.js';
import { settings } from '#lib/settings.svelte.js';

afterEach(() => {
	i18n.setLocale('en');
});

describe('i18n', () => {
	test('setLocale switches t() output and persists to settings', () => {
		i18n.setLocale('ko');
		expect(i18n.locale).toBe('ko');
		expect(settings.locale).toBe('ko');
		expect(i18n.t('common.ok')).toBe('확인');
		i18n.setLocale('en');
		expect(i18n.t('common.ok')).toBe('OK');
	});

	test('error() maps codes, strings, Error objects with a code, and unknowns', () => {
		i18n.setLocale('en');
		expect(i18n.error('send.insufficient')).toBe(i18n.t('errors.send.insufficient'));
		expect(i18n.error({ code: 'vault.wrongPassword' })).toBe(i18n.t('errors.vault.wrongPassword'));
		expect(i18n.error('nope.nope')).toBe(i18n.t('errors.unknown'));
		expect(i18n.error(new Error('boom'))).toBe(i18n.t('errors.unknown'));
		expect(i18n.error(undefined)).toBe(i18n.t('errors.unknown'));
		expect(i18n.error({ code: 42 })).toBe(i18n.t('errors.unknown'));
	});

	test('amount() formats satoshis', () => {
		expect(i18n.amount(150_000_000n)).toBe('1.5');
	});

	test('dateTime() returns a non-empty string for the locale', () => {
		expect(i18n.dateTime(1_700_000_000).length).toBeGreaterThan(0);
	});
});
