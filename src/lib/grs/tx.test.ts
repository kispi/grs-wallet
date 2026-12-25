import { CHAINS } from '../chains.js';
import { readFileSync } from 'node:fs';
import { Transaction } from 'groestlcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { parseTx as parseTxOn, serializeTx, txid as txidOn, vsize } from './tx.js';

const GRS = CHAINS.grs;
const parseTx = (raw: Uint8Array) => parseTxOn(GRS, raw);
const txid = (tx: ReturnType<typeof parseTx>) => txidOn(GRS, tx);

interface Fixture {
	txid: string;
	raw: string;
	inputIndex: number;
	prevouts: { value: string; script: string }[];
}
const fixtures = JSON.parse(
	readFileSync(new URL('../../../tests/fixtures/mainnet.json', import.meta.url), 'utf8')
) as { tip: number; txs: Record<string, Fixture> };

const fromHex = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
const entries = Object.entries(fixtures.txs);

it('has at least the three non-taproot fixtures', () => {
	for (const k of ['p2pkh', 'p2wpkh', 'p2sh-p2wpkh']) expect(fixtures.txs[k]).toBeDefined();
});

describe.each(entries)('mainnet %s transaction', (_kind, fx) => {
	const raw = fromHex(fx.raw);

	it('txid is a single sha256 of the non-witness serialization', () => {
		expect(txid(parseTx(raw))).toBe(fx.txid);
	});
	it('round-trips byte for byte', () => {
		expect(Buffer.from(serializeTx(parseTx(raw))).toString('hex')).toBe(fx.raw);
	});
	it('vsize matches groestlcoinjs-lib', () => {
		expect(vsize(parseTx(raw))).toBe(Transaction.fromHex(fx.raw).virtualSize());
	});
	it('rejects a truncated tx', () => {
		expect(() => parseTx(raw.slice(0, -1))).toThrow();
	});
	it('rejects trailing bytes', () => {
		const longer = new Uint8Array(raw.length + 1);
		longer.set(raw);
		expect(() => parseTx(longer)).toThrow();
	});
	it('rejects a truncated input list', () => {
		expect(() => parseTx(raw.slice(0, 10))).toThrow();
	});
});

describe('serializeTx withWitness=false', () => {
	it('strips the witness for a segwit tx and matches the library', () => {
		const fx = fixtures.txs['p2wpkh'];
		const stripped = serializeTx(parseTx(fromHex(fx.raw)), false);
		const lib = Transaction.fromHex(fx.raw)['__toBuffer'](undefined, undefined, false);
		expect(Buffer.from(stripped).toString('hex')).toBe(Buffer.from(lib).toString('hex'));
		expect(stripped.length).toBeLessThan(fx.raw.length / 2);
	});
});
