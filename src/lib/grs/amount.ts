import type { Chain } from '../chains.js';

/** All four coins divide into 10^8 units ("satoshis" here). */
const SATS_PER_COIN = 100_000_000n;

/**
 * Parses a decimal coin amount ("1.5", ".5", " 2 ") into satoshis. Returns null for anything else, including zero
 * and more than `chain.maxAmount`.
 */
export function parseAmount(chain: Chain, text: string): bigint | null {
	const m = /^(\d*)(?:\.(\d{0,8}))?$/.exec(text.trim());
	if (!m) return null;
	const [, whole, frac = ''] = m;
	if (whole === '' && frac === '') return null;
	const sats = BigInt(whole || '0') * SATS_PER_COIN + BigInt(frac.padEnd(8, '0'));
	return sats > 0n && sats <= chain.maxAmount ? sats : null;
}

/** Satoshis to a decimal coin string without trailing zeros or digit grouping. */
export function formatAmount(sats: bigint): string {
	const sign = sats < 0n ? '-' : '';
	const abs = sats < 0n ? -sats : sats;
	const whole = abs / SATS_PER_COIN;
	const frac = (abs % SATS_PER_COIN).toString().padStart(8, '0').replace(/0+$/, '');
	return `${sign}${whole}${frac ? `.${frac}` : ''}`;
}

/**
 * Display only: groups the integer digits of a plain decimal string in threes ("1234567.89012345" becomes
 * "1,234,567.89012345"). The fraction, a typed trailing "." and a leading "-" or "+" are left as they are. Never feed the
 * result to parsing, URIs, the clipboard or arithmetic; those keep the plain string from `formatAmount`.
 */
export function groupDigits(text: string): string {
	const m = /^([+-]?)(\d+)(.*)$/s.exec(text);
	if (!m) return text;
	const [, sign, whole, rest] = m;
	return `${sign}${whole!.replace(/\B(?=(\d{3})+$)/g, ',')}${rest}`;
}

/** Satoshis to a coin string for the screen: `formatAmount` with the integer part grouped in threes. */
export function formatAmountGrouped(sats: bigint): string {
	return groupDigits(formatAmount(sats));
}
