import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPriceStore, formatMoney, geckoUrl, MAX_SHOWN_AGE_MS, MIN_INTERVAL_MS, parseGecko, parsePaprika, paprikaUrl } from './prices.svelte.js';
import { settings } from './settings.svelte.js';

const NOW = Date.parse('2026-12-25T05:40:00Z');
// Real answers of 2026-12-25: CoinGecko still served a Groestlcoin price from August.
const GECKO = {
	bitcoin: { krw: 66372347, krw_24h_change: 4.84, usd: 49763, usd_24h_change: 4.92, last_updated_at: 1798177014 },
	litecoin: { krw: 56643, krw_24h_change: 0.56, usd: 42.47, usd_24h_change: 0.63, last_updated_at: 1798177014 },
	dogecoin: { krw: 67.32, krw_24h_change: 0.63, usd: 0.050477, usd_24h_change: 0.71, last_updated_at: 1798177014 },
	groestlcoin: { krw: 31.56, krw_24h_change: null, usd: 0.02366269, usd_24h_change: null, last_updated_at: 1786453190 }
};
const PAPRIKA_GRS = {
	last_updated: '2026-12-25T05:37:05Z',
	quotes: { KRW: { price: 23.15, percent_change_24h: 13.12 }, USD: { price: 0.01735, percent_change_24h: 13.12 } }
};

let answers: Record<string, unknown>;
let asked: string[];
beforeEach(() => {
	vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
	answers = { [geckoUrl()]: GECKO, [paprikaUrl('grs')]: PAPRIKA_GRS };
	asked = [];
	vi.stubGlobal('fetch', async (url: string) => {
		asked.push(url);
		return url in answers ? new Response(JSON.stringify(answers[url])) : new Response('', { status: 429 });
	});
	settings.locale = 'ko';
	settings.currency = 'krw';
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('parsing', () => {
	it('drops a price the source stopped updating', () => {
		const p = parseGecko(GECKO, NOW);
		expect(p.btc).toEqual({ krw: 66372347, usd: 49763, change: { krw: 4.84, usd: 4.92 } });
		expect(p.grs).toBeUndefined();
		expect(parsePaprika({ ...PAPRIKA_GRS, last_updated: '2026-12-20T00:00:00Z' }, NOW)).toBeNull();
	});
	it('takes nothing from an answer that is not one', () => {
		for (const bad of [null, [], 'x', { bitcoin: { krw: '1', usd: 1, last_updated_at: 1798177014 } }, { bitcoin: { krw: -1, usd: 1, last_updated_at: 1798177014 } }])
			expect(parseGecko(bad, NOW)).toEqual({});
		for (const bad of [null, {}, { ...PAPRIKA_GRS, last_updated: 'soon' }, { ...PAPRIKA_GRS, quotes: { KRW: { price: 0 } } }])
			expect(parsePaprika(bad, NOW)).toBeNull();
	});
});

describe('store', () => {
	it('fills a missing coin from the second service and values amounts', async () => {
		const s = createPriceStore();
		await s.refresh();
		expect(asked).toEqual([geckoUrl(), paprikaUrl('grs')]);
		expect(s.of('grs')).toEqual({ value: 23.15, change: 13.12 });
		expect(s.worth('btc', 50_000_000n)).toBe('≈ ₩33,186,174');
		settings.currency = 'usd';
		expect(s.worth('btc', 50_000_000n)).toBe('≈ $24,881.50');
	});
	it('asks nothing while turned off, and not again within the interval', async () => {
		const s = createPriceStore();
		settings.currency = 'off';
		await s.refresh();
		expect(asked).toEqual([]);
		settings.currency = 'krw';
		await s.refresh();
		await s.refresh();
		expect(asked).toHaveLength(2);
		settings.currency = 'off';
		expect(s.of('btc')).toBeNull();
	});
	it('keeps the last price through an outage, then hides it', async () => {
		const s = createPriceStore();
		await s.refresh();
		answers = {};
		vi.setSystemTime(NOW + MIN_INTERVAL_MS);
		await s.refresh();
		expect(s.of('btc')?.value).toBe(66372347);
		vi.setSystemTime(NOW + MAX_SHOWN_AGE_MS + 1);
		await s.refresh();
		expect(s.of('btc')).toBeNull();
	});
});

it('formats money by its size', () => {
	expect(formatMoney(0, 'krw', 'ko')).toBe('₩0');
	expect(formatMoney(67.32, 'krw', 'ko')).toBe('₩67.32');
	expect(formatMoney(0.050477, 'usd', 'en')).toBe('$0.0505');
	expect(formatMoney(49763, 'usd', 'en')).toBe('$49,763.00');
});
