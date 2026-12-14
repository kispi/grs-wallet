import { DEFAULT_SERVER, LEGACY_DEFAULT_SERVERS } from './backend/types.js';
import { validateServerUrl } from './serverUrl.js';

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
		const stored = typeof s.serverUrl === 'string' ? validateServerUrl(s.serverUrl) : null;
		if (stored) this.#serverUrl = LEGACY_DEFAULT_SERVERS.includes(stored) ? DEFAULT_SERVER : stored;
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
		const url = validateServerUrl(v);
		if (!url) throw new SettingsError();
		this.#serverUrl = url;
		this.#save();
	}

	#save(): void {
		try {
			// The default is not stored, so a later change of the built-in server reaches everyone who never picked one.
			const value: Record<string, string> = { locale: this.#locale };
			if (this.#serverUrl !== DEFAULT_SERVER) value.serverUrl = this.#serverUrl;
			globalThis.localStorage?.setItem(KEY, JSON.stringify(value));
		} catch {
			// in-memory only
		}
	}
}

export const settings = new Settings();
