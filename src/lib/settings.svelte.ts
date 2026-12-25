import { DEFAULT_SERVER, LEGACY_DEFAULT_SERVERS } from './backend/types.js';
import { CHAIN_IDS, DEFAULT_COIN, isChainId, type Chain, type ChainId } from './chains.js';
import { validateServerUrl } from './serverUrl.js';

export type Locale = 'ko' | 'en';
/** What prices are shown in; `off` also means none are fetched. */
export type CurrencySetting = 'krw' | 'usd' | 'off';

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
	/** The GRS server. It keeps its own field and storage key from before there were other coins. */
	#serverUrl = $state(DEFAULT_SERVER);
	/** Servers the person chose for the other coins; a coin without one uses the built-in list. */
	#servers = $state.raw<Partial<Record<ChainId, string>>>({});
	#coin = $state<ChainId>(DEFAULT_COIN);
	/** Null until the person picks one: then it follows the language. */
	#currency = $state<CurrencySetting | null>(null);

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
		const servers: Partial<Record<ChainId, string>> = {};
		const map = (s.servers && typeof s.servers === 'object' ? s.servers : {}) as Record<string, unknown>;
		for (const id of CHAIN_IDS) {
			const value = map[id];
			const url = id !== 'grs' && typeof value === 'string' ? validateServerUrl(value) : null;
			if (url) servers[id] = url;
		}
		this.#servers = servers;
		if (isChainId(s.coin)) this.#coin = s.coin;
		if (s.currency === 'krw' || s.currency === 'usd' || s.currency === 'off') this.#currency = s.currency;
	}

	get locale(): Locale {
		return this.#locale;
	}
	set locale(v: Locale) {
		this.#locale = v;
		this.#save();
	}

	get currency(): CurrencySetting {
		return this.#currency ?? (this.#locale === 'ko' ? 'krw' : 'usd');
	}
	set currency(v: CurrencySetting) {
		this.#currency = v;
		this.#save();
	}

	/** The selected coin. */
	get coin(): ChainId {
		return this.#coin;
	}
	set coin(v: ChainId) {
		this.#coin = v;
		this.#save();
	}

	/** The GRS server in use. */
	get serverUrl(): string {
		return this.#serverUrl;
	}
	set serverUrl(v: string) {
		const url = validateServerUrl(v);
		if (!url) throw new SettingsError();
		this.#serverUrl = url;
		this.#save();
	}

	/** The server the person chose for a coin, or null while the built-in list is in use. */
	customServer(id: ChainId): string | null {
		if (id === 'grs') return this.#serverUrl === DEFAULT_SERVER ? null : this.#serverUrl;
		return this.#servers[id] ?? null;
	}

	/** The servers to connect to: only the chosen one, or the built-in list in the order it is tried. */
	serversFor(chain: Chain): readonly string[] {
		const custom = this.customServer(chain.id);
		return custom ? [custom] : chain.servers;
	}

	/** Chooses a coin's server; null goes back to the built-in list. */
	setServer(id: ChainId, value: string | null): void {
		if (id === 'grs') {
			this.serverUrl = value ?? DEFAULT_SERVER;
			return;
		}
		const next = { ...this.#servers };
		if (value === null) delete next[id];
		else {
			const url = validateServerUrl(value);
			if (!url) throw new SettingsError();
			next[id] = url;
		}
		this.#servers = next;
		this.#save();
	}

	#save(): void {
		try {
			// Defaults are not stored, so a later change of a built-in server reaches everyone who never picked one.
			const value: Record<string, unknown> = { locale: this.#locale };
			if (this.#serverUrl !== DEFAULT_SERVER) value.serverUrl = this.#serverUrl;
			if (Object.keys(this.#servers).length) value.servers = this.#servers;
			if (this.#coin !== DEFAULT_COIN) value.coin = this.#coin;
			if (this.#currency) value.currency = this.#currency;
			globalThis.localStorage?.setItem(KEY, JSON.stringify(value));
		} catch {
			// in-memory only
		}
	}
}

export const settings = new Settings();
