/**
 * Simple marks for the coins other than Groestlcoin (which has its own artwork in `grsMark.ts`): a disc in the coin's
 * colour with its sign drawn as strokes. Own drawings, no external assets.
 */
import type { ChainId } from '../../chains.js';

/** Side of the square the shapes are drawn in; the disc fills it. */
export const COIN_MARK_SIZE = 100;

type OtherCoin = Exclude<ChainId, 'grs'>;

const DISC: Record<OtherCoin, string> = { btc: '#f7931a', ltc: '#345d9d', doge: '#b8992e' };

const GLYPH: Record<OtherCoin, string> = {
	// ₿: a B with the two strokes sticking out above and below.
	btc: 'M38 27V73M32 27H55C69 27 69 49 55 49H38M55 49C73 49 73 73 55 73H32M44 16V27M56 16V27M44 73V84M56 73V84',
	// Ł
	ltc: 'M47 21L36 74H70M28 57L61 42',
	// Ð
	doge: 'M37 25H49C80 25 80 75 49 75H37ZM26 50H54'
};

/** The mark's shapes as SVG markup, for a `0 0 100 100` box. Constant markup: safe to render as HTML. */
export function coinMarkShapes(coin: ChainId): string {
	if (coin === 'grs') return '';
	return (
		`<circle cx="50" cy="50" r="50" fill="${DISC[coin]}"/>` +
		`<path d="${GLYPH[coin]}" fill="none" stroke="#fff" stroke-width="9" stroke-linejoin="round"/>`
	);
}
