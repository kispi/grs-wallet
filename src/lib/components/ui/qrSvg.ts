import encodeQR from 'qr';
import type { ChainId } from '../../chains.js';
import { coinMarkShapes, COIN_MARK_SIZE } from './coinMark.js';
import { markDefs, markShapes } from './grsMark.js';

/** Quiet zone, in modules (the encoder draws it into the matrix). Scanners need it, so it is drawn even on a dark page. */
const BORDER = 4;

/** The centre logo's plate, as a share of the code's width without the quiet zone. */
const MARK_SHARE = 0.2;
/** Symbols above this version carry an alignment pattern at their centre, exactly where the plate goes. */
const MAX_MARK_VERSION = 6;
/** The plate may cover at most this share of the symbol's modules; error correction H recovers 30%, this leaves a wide margin. */
const MAX_PLATE_AREA = 0.06;

type Matrix = boolean[][];

/** Version of a symbol (1 to 40) from its module count, quiet zone excluded. */
const versionOf = (modules: number) => (modules - 17) / 4;

/** Plate side in modules: odd, so it is centred on the centre module. */
const plateSide = (modules: number) => Math.round((modules * MARK_SHARE) / 2) * 2 + 1;

/**
 * A QR code as a standalone SVG string: a white square with the dark modules drawn as one path of horizontal
 * runs. The colours are fixed (black on white) so the code scans in dark mode too. With `mark`, that coin's mark
 * sits on a white plate in the middle and the code is encoded with error correction H, but only when that is safe:
 * the symbol must be version 6 or lower (no centre alignment pattern) and the plate at most 6% of its modules.
 * Otherwise the plain code is drawn, with the default error correction and no mark.
 */
export function qrSvg(text: string, options: { mark?: ChainId } = {}): string {
	let matrix: Matrix = encodeQR(text, 'raw', { border: BORDER });
	let plate = 0;
	if (options.mark) {
		const strong: Matrix = encodeQR(text, 'raw', { border: BORDER, ecc: 'high' });
		const modules = strong.length - 2 * BORDER;
		const side = plateSide(modules);
		if (versionOf(modules) <= MAX_MARK_VERSION && (side * side) / (modules * modules) <= MAX_PLATE_AREA) {
			matrix = strong;
			plate = side;
		}
	}
	const size = matrix.length;
	let d = '';
	matrix.forEach((row, y) => {
		for (let x = 0; x < row.length; ) {
			if (!row[x]) {
				x++;
				continue;
			}
			const start = x;
			while (x < row.length && row[x]) x++;
			d += `M${start} ${y}h${x - start}v1h-${x - start}z`;
		}
	});
	let overlay = '';
	if (plate) {
		// One module of white around the disc inside the plate.
		const edge = (size - plate) / 2;
		const at = `translate(${size / 2} ${size / 2})`;
		const shapes =
			options.mark === 'grs'
				? `<g shape-rendering="geometricPrecision" transform="${at} scale(${(plate - 2) / 904}) translate(-478 -478)">${markShapes('qm')}</g>`
				: `<g shape-rendering="geometricPrecision" transform="${at} scale(${(plate - 2) / COIN_MARK_SIZE}) translate(${-COIN_MARK_SIZE / 2} ${-COIN_MARK_SIZE / 2})">${coinMarkShapes(options.mark!)}</g>`;
		overlay =
			(options.mark === 'grs' ? `<defs>${markDefs('qm')}</defs>` : '') +
			`<rect x="${edge}" y="${edge}" width="${plate}" height="${plate}" fill="#fff"/>` +
			shapes;
	}
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
		`<rect width="${size}" height="${size}" fill="#fff"/><path fill="#000" d="${d}"/>${overlay}</svg>`
	);
}
