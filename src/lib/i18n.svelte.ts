import { formatAmountGrouped } from '#lib/grs/amount.js';
import { settings } from '#lib/settings.svelte.js';
import { hasKey, translate, type Locale } from '#lib/i18n/translate.js';

export type { Locale } from '#lib/i18n/translate.js';

class I18n {
	/** Follows `settings.locale`, which already falls back to the browser language on load. */
	get locale(): Locale {
		return settings.locale;
	}

	setLocale(l: Locale): void {
		settings.locale = l;
	}

	t(key: string, params?: Record<string, string | number>): string {
		return translate(this.locale, key, params);
	}

	/** Translates an error code, or any object with a string `code`. Anything else becomes `errors.unknown`. */
	error(code: unknown): string {
		const c =
			typeof code === 'string'
				? code
				: code !== null && typeof code === 'object' && typeof (code as { code?: unknown }).code === 'string'
					? (code as { code: string }).code
					: '';
		const key = `errors.${c}`;
		return this.t(c && hasKey(key) ? key : 'errors.unknown');
	}

	/** For display only (integer part grouped: 1,234.5); amounts that are parsed, copied or put in a URI use `formatAmount`. */
	amount(sats: bigint): string {
		return formatAmountGrouped(sats);
	}

	dateTime(unixSeconds: number): string {
		return new Date(unixSeconds * 1000).toLocaleString(this.locale === 'ko' ? 'ko-KR' : 'en-US', {
			dateStyle: 'medium',
			timeStyle: 'short'
		});
	}
}

export const i18n = new I18n();
