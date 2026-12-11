import encodeQR from 'qr';

/** Quiet zone, in modules (the encoder draws it into the matrix). Scanners need it, so it is drawn even on a dark page. */
const BORDER = 4;

/**
 * A QR code as a standalone SVG string: a white square with the dark modules drawn as one path of horizontal
 * runs. The colours are fixed (black on white) so the code scans in dark mode too.
 */
export function qrSvg(text: string): string {
	const matrix = encodeQR(text, 'raw', { border: BORDER });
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
	return (
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
		`<rect width="${size}" height="${size}" fill="#fff"/><path fill="#000" d="${d}"/></svg>`
	);
}
