import { en } from './en.js';
import { ko } from './ko.js';

export type Locale = 'ko' | 'en';

const DICTIONARIES: Record<Locale, Readonly<Record<string, string>>> = { en, ko };

/** True only for own keys, so `toString` and `__proto__` are not mistaken for translations. */
export function hasKey(key: string): boolean {
	return Object.hasOwn(en, key);
}

/** Looks up `key` in the locale's dictionary and fills `{name}` placeholders. Missing keys come back as the key. */
export function translate(locale: Locale, key: string, params?: Record<string, string | number>): string {
	const dict = DICTIONARIES[locale];
	if (!Object.hasOwn(dict, key)) return key;
	const text = dict[key];
	if (!params) return text;
	// Function replacer: param values containing `$&` or similar stay literal.
	return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
		Object.hasOwn(params, name) ? String(params[name]) : whole
	);
}
