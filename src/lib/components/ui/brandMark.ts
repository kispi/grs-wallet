/**
 * The Gravex Wallet mark: an "X" whose four arms are the coins, joined by one key in the middle. Own drawing, in a
 * `0 0 100 100` box. `static/icon.svg` and `static/favicon.svg` hold the same paths.
 */
export const BRAND_TILE = '#0b1b2b';
export const BRAND_STROKE = 16;
export const BRAND_KEY = 'M50 41L59 50L50 59L41 50Z';
export const BRAND_ARMS: readonly { color: string; d: string }[] = [
	{ color: '#f7931a', d: 'M39 39L22 22' },
	{ color: '#5b8def', d: 'M61 39L78 22' },
	{ color: '#e3b93c', d: 'M61 61L78 78' },
	{ color: '#19b5e8', d: 'M39 61L22 78' }
];
