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
		expect(i18n.error('send.insufficient')).toBe('Not enough balance');
		expect(i18n.error({ code: 'vault.wrongPassword' })).toBe('Wrong password');
		const unknown = 'Something went wrong. Please try again.';
		expect(i18n.error('nope.nope')).toBe(unknown);
		expect(i18n.error(new Error('boom'))).toBe(unknown);
		expect(i18n.error(undefined)).toBe(unknown);
		expect(i18n.error({ code: 42 })).toBe(unknown);
		i18n.setLocale('ko');
		expect(i18n.error({ code: 'vault.wrongPassword' })).toBe('비밀번호가 틀렸어요');
		expect(i18n.error('nope.nope')).toBe('문제가 생겼어요. 다시 시도해 주세요.');
	});

	test('amount() formats satoshis', () => {
		expect(i18n.amount(150_000_000n)).toBe('1.5');
	});

	test('dateTime() formats a fixed timestamp per locale', () => {
		// 2023-11-14 22:13 UTC: the year and month hold in every time zone.
		i18n.setLocale('en');
		const en = i18n.dateTime(1_700_000_000);
		i18n.setLocale('ko');
		const ko = i18n.dateTime(1_700_000_000);
		expect(en).toMatch(/Nov/);
		expect(en).toContain('2023');
		expect(ko).toContain('2023');
		expect(ko).toMatch(/11/);
		expect(ko).not.toBe(en);
		expect(ko).not.toMatch(/Nov/);
	});
});
