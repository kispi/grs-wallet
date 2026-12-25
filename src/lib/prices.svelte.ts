/**
 * Market prices, for display only: no amount that is typed, signed or sent ever comes from here.
 *
 * Every wallet asks the same question (all coins, both currencies), so the services learn an IP address and nothing
 * about which coins are held. CoinGecko answers first; a coin it does not know or has not updated for a day (it keeps
 * serving the last price of a coin whose markets died) is asked from CoinPaprika.
 */
import { CHAIN_IDS, CHAINS, type ChainId } from './chains.js';
import { settings } from './settings.svelte.js';

export type Currency = 'krw' | 'usd';

export interface Price {
	krw: number;
	usd: number;
	/** Percent over 24 hours; null when unknown. */
	change: { krw: number | null; usd: number | null };
}
type Prices = Partial<Record<ChainId, Price>>;

/** A price the source has not updated for this long is not a price any more. */
export const MAX_SOURCE_AGE_S = 86_400;
/** Not asked again sooner than this. */
export const MIN_INTERVAL_MS = 60_000;
/** A price fetched longer ago than this is hidden rather than shown as current. */
export const MAX_SHOWN_AGE_MS = 1_800_000;
const TIMEOUT_MS = 10_000;

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const fresh = (seconds: unknown, now: number): boolean => positive(seconds) && now / 1000 - seconds < MAX_SOURCE_AGE_S;

export const geckoUrl = (): string =>
	`https://api.coingecko.com/api/v3/simple/price?ids=${CHAIN_IDS.map((id) => CHAINS[id].priceIds.gecko).join(',')}` +
	'&vs_currencies=usd,krw&include_24hr_change=true&include_last_updated_at=true';
export const paprikaUrl = (id: ChainId): string =>
	`https://api.coinpaprika.com/v1/tickers/${CHAINS[id].priceIds.paprika}?quotes=USD,KRW`;

export function parseGecko(body: unknown, now: number): Prices {
	const out: Prices = {};
	for (const id of CHAIN_IDS) {
		const p = obj(obj(body)[CHAINS[id].priceIds.gecko]);
		if (!positive(p.krw) || !positive(p.usd) || !fresh(p.last_updated_at, now)) continue;
		out[id] = { krw: p.krw, usd: p.usd, change: { krw: finite(p.krw_24h_change), usd: finite(p.usd_24h_change) } };
	}
	return out;
}

export function parsePaprika(body: unknown, now: number): Price | null {
	const b = obj(body);
	const krw = obj(obj(b.quotes).KRW);
	const usd = obj(obj(b.quotes).USD);
	if (!positive(krw.price) || !positive(usd.price)) return null;
	if (typeof b.last_updated !== 'string' || !fresh(Date.parse(b.last_updated) / 1000, now)) return null;
	return {
		krw: krw.price,
		usd: usd.price,
		change: { krw: finite(krw.percent_change_24h), usd: finite(usd.percent_change_24h) }
	};
}

async function getJson(url: string): Promise<unknown> {
	const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	return res.json();
}

/** Digits that make sense for the size of the number: no decimals for big won amounts, a few for tiny ones. */
export function formatMoney(value: number, currency: Currency, locale: 'ko' | 'en'): string {
	const abs = Math.abs(value);
	const digits: Intl.NumberFormatOptions =
		value !== 0 && abs < 1
			? { maximumSignificantDigits: 3 }
			: currency === 'krw' && (abs >= 100 || value === 0)
				? { maximumFractionDigits: 0 }
				: { minimumFractionDigits: 2, maximumFractionDigits: 2 };
	return new Intl.NumberFormat(locale === 'ko' ? 'ko-KR' : 'en-US', {
		style: 'currency',
		currency: currency.toUpperCase(),
		currencyDisplay: 'narrowSymbol',
		...digits
	}).format(value);
}

class PriceStore {
	#prices = $state.raw<Prices>({});
	#fetchedAt: Partial<Record<ChainId, number>> = {};
	#askedAt = -Infinity;
	#running = false;

	/** Fetches unless prices are turned off or were asked for a moment ago. Never throws: a price is a nicety. */
	async refresh(): Promise<void> {
		const now = Date.now();
		if (settings.currency === 'off' || this.#running || now - this.#askedAt < MIN_INTERVAL_MS) return;
		this.#running = true;
		this.#askedAt = now;
		try {
			const found = await getJson(geckoUrl()).then((b) => parseGecko(b, now), (): Prices => ({}));
			await Promise.all(
				CHAIN_IDS.filter((id) => !found[id]).map(async (id) => {
					const price = await getJson(paprikaUrl(id)).then((b) => parsePaprika(b, now), () => null);
					if (price) found[id] = price;
				})
			);
			const next: Prices = {};
			for (const id of CHAIN_IDS) {
				if (found[id]) this.#fetchedAt[id] = now;
				else if (now - (this.#fetchedAt[id] ?? -Infinity) > MAX_SHOWN_AGE_MS) continue;
				next[id] = found[id] ?? this.#prices[id];
			}
			this.#prices = next;
		} finally {
			this.#running = false;
		}
	}

	/** The price of one coin in the chosen currency with its 24-hour change, or null when unknown or turned off. */
	of(id: ChainId): { value: number; change: number | null } | null {
		const currency = settings.currency;
		const p = currency === 'off' ? undefined : this.#prices[id];
		return p && currency !== 'off' ? { value: p[currency], change: p.change[currency] } : null;
	}

	/** An amount in the chosen currency, ready to show ("≈ ₩1,234"), or null when there is no price. */
	worth(id: ChainId, sats: bigint): string | null {
		const p = this.of(id);
		return p && `≈ ${this.format((Number(sats) / 1e8) * p.value)}`;
	}

	format(value: number): string {
		const currency = settings.currency;
		return currency === 'off' ? '' : formatMoney(value, currency, settings.locale);
	}
}

export const createPriceStore = (): PriceStore => new PriceStore();
export const prices = createPriceStore();
