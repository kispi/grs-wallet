import encodeQR from 'qr';
import { markDefs, markShapes } from './grsMark.js';

/** Quiet zone, in modules (the encoder draws it into the matrix). Scanners need it, so it is drawn even on a dark page. */
const BORDER = 4;

/** The centre logo's plate, as a share of the code's width without the quiet zone; with error correction H this is well inside what a scanner can lose. */
const MARK_SHARE = 0.2;

/**
 * A QR code as a standalone SVG string: a white square with the dark modules drawn as one path of horizontal
 * runs. The colours are fixed (black on white) so the code scans in dark mode too. With `mark`, the code is encoded
 * with the highest error correction and the Groestlcoin mark sits on a white plate in the middle.
 */
export function qrSvg(text: string, options: { mark?: boolean } = {}): string {
	const matrix = encodeQR(text, 'raw', { border: BORDER, ...(options.mark ? { ecc: 'high' as const } : {}) });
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
	if (options.mark) {
		// An odd number of modules keeps the plate centred on the centre module; one module of white around the disc.
		const code = size - 2 * BORDER;
		const plate = Math.round((code * MARK_SHARE) / 2) * 2 + 1;
		const edge = (size - plate) / 2;
		const disc = plate - 2;
		const scale = disc / 904;
		overlay =
			`<defs>${markDefs('qm')}</defs><rect x="${edge}" y="${edge}" width="${plate}" height="${plate}" fill="#fff"/>` +
			`<g shape-rendering="geometricPrecision" transform="translate(${size / 2} ${size / 2}) scale(${scale}) translate(-478 -478)">${markShapes('qm')}</g>`;
	}
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
		`<rect width="${size}" height="${size}" fill="#fff"/><path fill="#000" d="${d}"/>${overlay}</svg>`
	);
}
