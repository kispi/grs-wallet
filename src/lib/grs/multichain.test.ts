import { readFileSync } from 'node:fs';
import { Transaction } from 'groestlcoinjs-lib';
import { describe, expect, it } from 'vitest';
import { CHAINS, type ChainId } from '../chains.js';
import { ecdsaSign, sighashWitnessV0, signInput, verifyInput, type Prevout } from './sign.js';
import { parseTx, serializeTx, txid, vsize } from './tx.js';

const { grs, btc, ltc, doge } = CHAINS;
const hex = (h: string): Uint8Array => Uint8Array.from(Buffer.from(h, 'hex'));
const toHex = (b: Uint8Array): string => Buffer.from(b).toString('hex');

interface FixtureTx {
	txid: string;
	raw: string;
	inputIndex: number;
	prevouts: { value: string; script: string }[];
}
/** Public mainnet data; `txid` is what the server (for HogEx: the explorer) files the transaction under. */
const fixtures = JSON.parse(readFileSync(new URL('../../../tests/fixtures/multicoin.json', import.meta.url), 'utf8')) as {
	txs: Record<'btcP2wpkh' | 'ltcP2wpkh' | 'dogeP2pkh', FixtureTx>;
	mweb: Record<'ltcHogEx' | 'ltcHogExPegs', { txid: string; raw: string }>;
	headers: Record<'btc' | 'ltc' | 'doge', { header: string; next: string }>;
};
const prevoutsOf = (f: FixtureTx): Prevout[] => f.prevouts.map((p) => ({ value: BigInt(p.value), script: hex(p.script) }));

describe.each([
	['btc', 'btcP2wpkh'],
	['ltc', 'ltcP2wpkh'],
	['doge', 'dogeP2pkh']
] as const)('mainnet %s transaction', (id: ChainId, name) => {
	const chain = CHAINS[id];
	const fx = fixtures.txs[name];

	it('txid matches', () => {
		expect(txid(chain, parseTx(chain, hex(fx.raw)))).toBe(fx.txid);
	});
	it('round-trips byte for byte and has the size another parser finds', () => {
		expect(toHex(serializeTx(parseTx(chain, hex(fx.raw))))).toBe(fx.raw);
		expect(vsize(parseTx(chain, hex(fx.raw)))).toBe(Transaction.fromHex(fx.raw).virtualSize());
	});
	it('the real signature verifies', () => {
		expect(verifyInput(chain, parseTx(chain, hex(fx.raw)), fx.inputIndex, prevoutsOf(fx))).toBe(true);
	});
	it('a changed output fails', () => {
		const tx = parseTx(chain, hex(fx.raw));
		tx.outs[0].value += 1n;
		expect(verifyInput(chain, tx, fx.inputIndex, prevoutsOf(fx))).toBe(false);
	});
	it("does not verify under Groestlcoin's single SHA-256", () => {
		expect(verifyInput(grs, parseTx(grs, hex(fx.raw)), fx.inputIndex, prevoutsOf(fx))).toBe(false);
		expect(txid(grs, parseTx(grs, hex(fx.raw)))).not.toBe(fx.txid);
	});
});

describe('Litecoin MWEB serialization', () => {
	it.each(['ltcHogEx', 'ltcHogExPegs'] as const)('%s: a real transaction with the MWEB flag (00 08)', (name) => {
		const fx = fixtures.mweb[name];
		expect(fx.raw.slice(8, 12)).toBe('0008');
		const tx = parseTx(ltc, hex(fx.raw));
		expect(txid(ltc, tx)).toBe(fx.txid);
		// Written back without the marker and the extension: the canonical transaction, never the MWEB form.
		const out = toHex(serializeTx(tx));
		expect(out).toBe(fx.raw.slice(0, 8) + fx.raw.slice(12, -10) + fx.raw.slice(-8));
		expect(txid(ltc, parseTx(ltc, hex(out)))).toBe(fx.txid);
	});

	it.each([btc, doge, grs])('$id refuses the MWEB flag', (chain) => {
		expect(() => parseTx(chain, hex(fixtures.mweb.ltcHogEx.raw))).toThrow();
	});

	// Flags 09 (witness + MWEB), built from a real witness transaction the way Litecoin Core serializes a peg-in: the
	// extension sits between the witnesses and the locktime.
	const fx = fixtures.txs.ltcP2wpkh;
	const blob = '01' + 'ab'.repeat(70);
	const pegIn = fx.raw.slice(0, 8) + '0009' + fx.raw.slice(12, -8) + blob + fx.raw.slice(-8);

	it('parses witness + MWEB, skipping the extension', () => {
		expect(fx.raw.slice(8, 12)).toBe('0001');
		const tx = parseTx(ltc, hex(pegIn));
		expect(txid(ltc, tx)).toBe(fx.txid);
		expect(verifyInput(ltc, tx, fx.inputIndex, prevoutsOf(fx))).toBe(true);
		expect(toHex(serializeTx(tx))).toBe(fx.raw);
	});

	it('still needs the witnesses and the locktime to be whole', () => {
		expect(() => parseTx(ltc, hex(pegIn.slice(0, 120)))).toThrow();
		// Nothing at all where the extension should be.
		expect(() => parseTx(ltc, hex(fx.raw.slice(0, 8) + '0009' + fx.raw.slice(12)))).toThrow();
	});

	it('rejects unknown flags', () => {
		for (const flags of ['02', '03', '0b', '10', '00']) {
			const raw = fx.raw.slice(0, 10) + flags + fx.raw.slice(12);
			expect(() => parseTx(ltc, hex(raw)), flags).toThrow();
		}
	});

	it('other chains reject flags 09', () => {
		for (const chain of [btc, doge, grs]) expect(() => parseTx(chain, hex(pegIn))).toThrow();
	});
});

describe('block hashes', () => {
	// The next block's header names this one's hash in bytes 4..36.
	it.each(['btc', 'ltc', 'doge'] as const)('%s: matches the previous-block field of the next header', (id) => {
		const { header, next } = fixtures.headers[id];
		const want = toHex(hex(next).slice(4, 36).reverse());
		expect(CHAINS[id].headerHash(hex(header).slice(0, 80))).toBe(want);
	});
	it('the Dogecoin header from the server carries merged-mining data', () => {
		expect(hex(fixtures.headers.doge.header).length).toBeGreaterThan(80);
		expect(hex(fixtures.headers.btc.header)).toHaveLength(80);
		expect(hex(fixtures.headers.ltc.header)).toHaveLength(80);
	});
});

// The official examples of BIP143.
describe('BIP143 vectors (Bitcoin)', () => {
	it('native P2WPKH: sighash and signature of input 1', () => {
		const tx = parseTx(
			btc,
			hex(
				'0100000002fff7f7881a8099afa6940d42d1e7f6362bec38171ea3edf433541db4e4ad969f0000000000eeffffffef51e1b804cc89d182d279655c3aa89e815b1b309fe287d9b2b55d57b90ec68a0100000000ffffffff02202cb206000000001976a9148280b37df378db99f66f85c95a783a76ac7a6d5988ac9093510d000000001976a9143bde42dbee7e4dbe6a21b2d50ce2f0167faa815988ac11000000'
			)
		);
		const code = hex('76a9141d0f172a0ecb48aee1be1f2687d2963ae33f71a188ac');
		const hash = sighashWitnessV0(btc, tx, 1, code, 600_000_000n);
		expect(toHex(hash)).toBe('c37af31116d1b27caf68aae9e3ac82f1477929014d5b917657d0eb49478cb670');
		const sig = ecdsaSign(hash, hex('619c335025c7f4012e556c2a58b2506e30b8511b53ade95ea316fd8c3286feb9'));
		expect(toHex(sig)).toBe(
			'304402203609e17b84f6a7d30c80bfa610b5b4542f32a8a0d5447a12fb1366d7f01cc44a0220573a954c4518331561406f90300e8f3358f51928d43c212a8caed02de67eebee01'
		);
	});

	it('P2SH-P2WPKH: sighash and the whole signed transaction', () => {
		const tx = parseTx(
			btc,
			hex(
				'0100000001db6b1b20aa0fd7b23880be2ecbd4a98130974cf4748fb66092ac4d3ceb1a54770100000000feffffff02b8b4eb0b000000001976a914a457b684d7f0d539a46a45bbc043f35b59d0d96388ac0008af2f000000001976a914fd270b1ee6abcaea97fea7ad0402e8bd8ad6d77c88ac92040000'
			)
		);
		const code = hex('76a91479091972186c449eb1ded22b78e40d009bdf008988ac');
		expect(toHex(sighashWitnessV0(btc, tx, 0, code, 1_000_000_000n))).toBe(
			'64f3b0f4dd2bb3aa1ce8566d220cc74dda9df97d8490cc81d89d735c92e59fb6'
		);
		const prevouts = [{ value: 1_000_000_000n, script: hex('a9144733f37cf4db86fbc2efed2500b4f4e49f31202387') }];
		signInput(btc, tx, 0, 'p2sh-p2wpkh', hex('eb696a065ef48a2192da5b28b694f87544b30fae8327c4510137a922f32c6dcf'), prevouts);
		expect(toHex(serializeTx(tx))).toBe(
			'01000000000101db6b1b20aa0fd7b23880be2ecbd4a98130974cf4748fb66092ac4d3ceb1a5477010000001716001479091972186c449eb1ded22b78e40d009bdf0089feffffff02b8b4eb0b000000001976a914a457b684d7f0d539a46a45bbc043f35b59d0d96388ac0008af2f000000001976a914fd270b1ee6abcaea97fea7ad0402e8bd8ad6d77c88ac02473044022047ac8e878352d3ebbde1c94ce3a10d057c24175747116f8288e5d794d12d482f0220217f36a485cae903c713331d877c1f64677e3622ad4010726870540656fe9dcb012103ad1d8e89212f0b92c74d23bb710c00662ad1470198ac48c43f7d6f93a2a2687392040000'
		);
		expect(verifyInput(btc, tx, 0, prevouts)).toBe(true);
	});
});
