import { describe, expect, it } from 'vitest';
import { accountXpub, deriveOutput, mnemonicToSeed } from './grs/keys.js';
import { readPayHash, stashPayment, takePayment } from './payLink.js';

// m/84'/17'/0'/0/0 of the public BIP39 test mnemonic ("abandon ... about").
const ADDR = 'grs1qrm2uggqj846nljryvmuga56vtwfey0dtnc4z55';

function fakeStore(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (k: string) => data.get(k) ?? null,
		setItem: (k: string, v: string) => void data.set(k, v),
		removeItem: (k: string) => void data.delete(k)
	};
}

describe('readPayHash error callback', () => {
	it('reports why a link was refused, e.g. a taproot destination', () => {
		const seed = mnemonicToSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
		const tr = deriveOutput(accountXpub(seed, 'p2tr'), 'p2tr', 0, 0).address;
		const errors: unknown[] = [];
		expect(readPayHash(`#groestlcoin:${tr}`, (e) => errors.push(e))).toBeNull();
		expect(errors).toEqual([expect.objectContaining({ code: 'address.taprootSend' })]);
	});
});

describe('readPayHash', () => {
	it('reads an address with and without an amount', () => {
		expect(readPayHash(`#groestlcoin:${ADDR}`)).toEqual({ address: ADDR });
		expect(readPayHash(`#groestlcoin:${ADDR}?amount=0.1`)).toEqual({ address: ADDR, amount: 10000000n });
	});

	it('accepts a percent-encoded fragment', () => {
		expect(readPayHash(`#groestlcoin%3A${ADDR}%3Famount%3D2`)).toEqual({ address: ADDR, amount: 200000000n });
	});

	it('returns null for anything that is not a valid groestlcoin: URI', () => {
		expect(readPayHash('')).toBeNull();
		expect(readPayHash('#')).toBeNull();
		expect(readPayHash(`#${ADDR}`)).toBeNull();
		expect(readPayHash('#groestlcoin:nope')).toBeNull();
		expect(readPayHash('#bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toBeNull();
		expect(readPayHash('#groestlcoin:%E0%A4%A')).toBeNull();
	});
});

describe('stashPayment / takePayment', () => {
	it('round-trips once, then is empty', () => {
		const s = fakeStore();
		expect(stashPayment({ address: ADDR, amount: 150000000n }, s)).toBe(true);
		expect(takePayment(s)).toEqual({ address: ADDR, amount: 150000000n });
		expect(takePayment(s)).toBeNull();
	});

	it('stores only the payment URI', () => {
		const s = fakeStore();
		stashPayment({ address: ADDR }, s);
		expect([...s.data.values()]).toEqual([`groestlcoin:${ADDR}`]);
	});

	it('validates again on the way out and clears a bad entry', () => {
		const s = fakeStore({ 'grs-wallet-pay': 'groestlcoin:tampered' });
		expect(takePayment(s)).toBeNull();
		expect(s.data.size).toBe(0);
	});

	it('reports a refusing or missing store', () => {
		const refusing = { ...fakeStore(), setItem: () => { throw new Error('quota'); } };
		expect(stashPayment({ address: ADDR }, refusing)).toBe(false);
		expect(takePayment({ ...fakeStore(), getItem: () => { throw new Error('denied'); } })).toBeNull();
	});
});
