const SATS_PER_GRS = 100_000_000n;
/** Total GRS supply cap (105,000,000 GRS); anything larger is a typo or an attack. */
const MAX_SATS = 105_000_000n * SATS_PER_GRS;

/** Parses a decimal GRS string ("1.5", ".5", " 2 ") into satoshis. Returns null for anything else, including zero and more than the total supply. */
export function parseAmount(text: string): bigint | null {
	const m = /^(\d*)(?:\.(\d{0,8}))?$/.exec(text.trim());
	if (!m) return null;
	const [, whole, frac = ''] = m;
	if (whole === '' && frac === '') return null;
	const sats = BigInt(whole || '0') * SATS_PER_GRS + BigInt(frac.padEnd(8, '0'));
	return sats > 0n && sats <= MAX_SATS ? sats : null;
}

/** Satoshis to a GRS decimal string without trailing zeros or digit grouping. */
export function formatAmount(sats: bigint): string {
	const sign = sats < 0n ? '-' : '';
	const abs = sats < 0n ? -sats : sats;
	const whole = abs / SATS_PER_GRS;
	const frac = (abs % SATS_PER_GRS).toString().padStart(8, '0').replace(/0+$/, '');
	return `${sign}${whole}${frac ? `.${frac}` : ''}`;
}
