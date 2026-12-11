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

	test('with the centre mark: still black modules on white, and it decodes even if the mark scans as solid black', () => {
		const text = `https://wallet.example/pay#groestlcoin:grs1p${'q'.repeat(58)}?amount=12345.12345678`;
		const svg = qrSvg(text, { mark: true });
		expect(svg).toContain('<rect x=');
		expect(svg).not.toMatch(/<script|href/);
		const { width, data } = rasterize(svg);
		const rect = /<rect x="([\d.]+)" y="[\d.]+" width="(\d+)"/.exec(svg)!;
		const [edge, plate] = [Number(rect[1]), Number(rect[2])];
		const c = width / 2;
		const r = ((plate - 2) / 2) * SCALE;
		for (let y = 0; y < width; y++)
			for (let x = 0; x < width; x++) {
				const inPlate = x >= edge * SCALE && x < (edge + plate) * SCALE && y >= edge * SCALE && y < (edge + plate) * SCALE;
				if (!inPlate) continue;
				const dark = (x - c) ** 2 + (y - c) ** 2 <= r * r;
				const i = (y * width + x) * 4;
				data[i] = data[i + 1] = data[i + 2] = dark ? 0 : 255;
			}
		expect(decodeQR({ width, height: width, data })).toBe(text);
		// The plate must stay a small part of the code: under 5% of its area.
		expect((plate * plate) / (width / SCALE - 8) ** 2).toBeLessThan(0.05);
	});
});
