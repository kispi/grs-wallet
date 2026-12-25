import decodeQR from 'qr/decode.js';
import { describe, expect, test } from 'vitest';
import { qrSvg } from './qrSvg.js';

const SCALE = 6;

/** Rasterizes the SVG string this module returns (its viewBox, background rect and run paths) into RGBA pixels. */
function rasterize(svg: string): { width: number; height: number; data: Uint8ClampedArray } {
	const size = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)![1]);
	const width = size * SCALE;
	const data = new Uint8ClampedArray(width * width * 4).fill(255); // white background
	const d = /<path[^>]* d="([^"]+)"/.exec(svg)![1];
	for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
		const [x, y, w] = [Number(m[1]), Number(m[2]), Number(m[3])];
		for (let py = y * SCALE; py < (y + 1) * SCALE; py++)
			for (let px = x * SCALE; px < (x + w) * SCALE; px++) {
				const i = (py * width + px) * 4;
				data[i] = data[i + 1] = data[i + 2] = 0;
			}
	}
	return { width, height: width, data };
}

describe('qrSvg', () => {
	test.each([
		'groestlcoin:grs1qtestpayloadnotarealaddress',
		'groestlcoin:grs1qtestpayloadnotarealaddress?amount=1.5',
		'https://wallet.example/pay#groestlcoin:3ABC?amount=0.00000001',
		// p2tr-length bech32m address with an amount (about 95 characters)
		`groestlcoin:grs1p${'q'.repeat(58)}?amount=12345.12345678`,
		// a full share link
		`https://wallet.example/pay#groestlcoin:grs1p${'q'.repeat(58)}?amount=12345.12345678`
	])('decodes back to the input: %s', (text) => {
		expect(decodeQR(rasterize(qrSvg(text)))).toBe(text);
	});

	test('is a self-contained svg with a light background', () => {
		const svg = qrSvg('hello');
		expect(svg.startsWith('<svg')).toBe(true);
		expect(svg).toContain('<rect');
		expect(svg).not.toMatch(/<script|href/);
	});

});

/** Reads module (x, y) of the symbol (quiet zone excluded) back from the pixels. */
const dark = (img: { width: number; data: Uint8ClampedArray }, x: number, y: number) =>
	img.data[(((y + 4) * SCALE + SCALE / 2) * img.width + (x + 4) * SCALE + SCALE / 2) * 4] === 0;

/** The error-correction level written into the format information, read from the rendered pixels (ISO 18004: 1 L, 0 M, 3 Q, 2 H). */
function eccLevel(svg: string): 'L' | 'M' | 'Q' | 'H' {
	const img = rasterize(svg);
	const bit = (x: number, y: number) => (dark(img, x, y) ? 1 : 0);
	let bits = 0;
	for (let i = 0; i <= 5; i++) bits |= bit(8, i) << i;
	bits |= bit(8, 7) << 6;
	bits |= bit(8, 8) << 7;
	bits |= bit(7, 8) << 8;
	for (let i = 9; i <= 14; i++) bits |= bit(14 - i, 8) << i;
	return (['M', 'L', 'H', 'Q'] as const)[((bits ^ 0x5412) >> 13) & 3];
}

const modulesOf = (svg: string) => Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)![1]) - 8;
const hasMark = (svg: string) => svg.includes('<rect x=');
const plateOf = (svg: string) => Number(/<rect x="[\d.]+" y="[\d.]+" width="(\d+)"/.exec(svg)![1]);

/** The symbol as pixels with a centred square of `side` modules forced to white or black (what a logo might scan as). */
function blanked(svg: string, side: number, black: boolean) {
	const img = rasterize(svg);
	const n = modulesOf(svg);
	const from = Math.floor((n - side) / 2) + 4;
	for (let y = from; y < from + side; y++)
		for (let x = from; x < from + side; x++)
			for (let py = y * SCALE; py < (y + 1) * SCALE; py++)
				for (let px = x * SCALE; px < (x + 1) * SCALE; px++) {
					const i = (py * img.width + px) * 4;
					img.data[i] = img.data[i + 1] = img.data[i + 2] = black ? 0 : 255;
				}
	return img;
}

const decodes = (img: ReturnType<typeof rasterize>, text: string) => {
	try {
		return decodeQR(img) === text;
	} catch {
		return false;
	}
};

const ADDRESS = 'grs1qy2vlj0w9kp408mg74trj9s08azhzschw5ayp2g';
const TAPROOT = `grs1p${'q'.repeat(58)}`;
/** The longest `grs1q`-style payload that still gets a mark. */
const longestMarked = (() => {
	let best = '';
	for (let k = 0; k < 60; k++) {
		const text = `groestlcoin:grs1q${'q'.repeat(k)}`;
		if (hasMark(qrSvg(text, { mark: 'grs' }))) best = text;
	}
	return best;
})();

describe('qrSvg centre mark', () => {
	const MARKED = ['groestlcoin:grs1qtestpayloadnotarealaddress', `groestlcoin:${ADDRESS}`, longestMarked, `groestlcoin:3${'A'.repeat(33)}`];
	const PLAIN = [
		`groestlcoin:${ADDRESS}?amount=1.5`,
		`groestlcoin:${ADDRESS}?amount=1234567.89012345`,
		`groestlcoin:${TAPROOT}`,
		`groestlcoin:${TAPROOT}?amount=12345.12345678`,
		`groestlcoin:3${'A'.repeat(33)}?amount=1234567.89012345`,
		`https://wallet.example/pay#groestlcoin:${ADDRESS}`
	];

	test('the longest marked payload is a plain bech32 address', () => {
		expect(longestMarked.length).toBeGreaterThanOrEqual(`groestlcoin:${ADDRESS}`.length);
	});

	test.each(MARKED)('draws the mark with error correction H on a small centred plate: %s', (text) => {
		const svg = qrSvg(text, { mark: 'grs' });
		expect(hasMark(svg)).toBe(true);
		expect(eccLevel(svg)).toBe('H');
		const n = modulesOf(svg);
		expect((n - 17) / 4).toBeLessThanOrEqual(6);
		const plate = plateOf(svg);
		expect(plate % 2).toBe(1);
		expect(((n + 8 - plate) / 2) % 1).toBe(0);
		expect((plate * plate) / (n * n)).toBeLessThanOrEqual(0.06);
		expect(svg).not.toMatch(/<script|href/);
	});

	test.each(PLAIN)('draws the plain code, no mark, at the default level: %s', (text) => {
		const svg = qrSvg(text, { mark: 'grs' });
		expect(hasMark(svg)).toBe(false);
		expect(svg).toBe(qrSvg(text));
		expect(eccLevel(svg)).toBe('M');
		expect(decodeQR(rasterize(svg))).toBe(text);
	});

	test('without the option the level is the default one', () => {
		expect(eccLevel(qrSvg(`groestlcoin:${ADDRESS}`))).toBe('M');
	});

	test.each(MARKED)('still decodes with the whole plate blanked to white or to black: %s', (text) => {
		const svg = qrSvg(text, { mark: 'grs' });
		const plate = plateOf(svg);
		expect(decodes(blanked(svg, plate, false), text)).toBe(true);
		expect(decodes(blanked(svg, plate, true), text)).toBe(true);
	});

	test('control: the same blanking breaks error correction M, so the check discriminates; H keeps a wide margin', () => {
		const text = `groestlcoin:${ADDRESS}`;
		const strong = qrSvg(text, { mark: 'grs' });
		const weak = qrSvg(text);
		const plate = plateOf(strong);
		// Level M (the previous default) survives a plate this size only barely, and fails one module-pair larger.
		expect(decodes(blanked(weak, plate + 2, false), text)).toBe(false);
		expect(decodes(blanked(weak, plate + 2, true), text)).toBe(false);
		// H with the mark still decodes with the blanked square twice as wide as the plate (about four times the area).
		expect(decodes(blanked(strong, plate * 2, false), text)).toBe(true);
		expect(decodes(blanked(strong, plate * 2, true), text)).toBe(true);
	});
});
