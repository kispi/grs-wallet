import { DEFAULT_SERVER } from './backend/types.js';

export type Locale = 'ko' | 'en';

const KEY = 'grs-wallet:settings';

/** Thrown for a server URL that is not wss://. Plaintext sockets would expose every address queried. */
export class SettingsError extends Error {
	code = 'settings.serverUrl' as const;
	constructor() {
		super('settings.serverUrl');
		this.name = 'SettingsError';
	}
}

function isWss(url: string): boolean {
	try {
		return new URL(url).protocol === 'wss:';
	} catch {
		return false;
	}
}

// localStorage may be missing (tests) or throw (blocked storage); settings then just live in memory.
function read(): Record<string, unknown> {
	try {
		const raw = globalThis.localStorage?.getItem(KEY);
		const v = raw ? JSON.parse(raw) : null;
		return v && typeof v === 'object' ? v : {};
	} catch {
		return {};
	}
}

class Settings {
	#locale = $state<Locale>('ko');
	#serverUrl = $state(DEFAULT_SERVER);

	/** Reads stored values; call once from init, never at import time. */
	load(): void {
		const s = read();
		if (s.locale === 'ko' || s.locale === 'en') this.#locale = s.locale;
		else {
			const lang = globalThis.navigator?.language ?? '';
			this.#locale = lang.toLowerCase().startsWith('ko') ? 'ko' : 'en';
		}
		if (typeof s.serverUrl === 'string' && isWss(s.serverUrl)) this.#serverUrl = s.serverUrl;
	}

	get locale(): Locale {
		return this.#locale;
	}
	set locale(v: Locale) {
		this.#locale = v;
		this.#save();
	}

	get serverUrl(): string {
		return this.#serverUrl;
	}
	set serverUrl(v: string) {
		if (!isWss(v)) throw new SettingsError();
		this.#serverUrl = v;
		this.#save();
	}

	#save(): void {
		try {
			globalThis.localStorage?.setItem(KEY, JSON.stringify({ locale: this.#locale, serverUrl: this.#serverUrl }));
		} catch {
			// in-memory only
		}
	}
}

export const settings = new Settings();
