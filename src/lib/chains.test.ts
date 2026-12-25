import { createHash } from 'node:crypto';
import { base58, bech32 as scureBech32 } from '@scure/base';
import { bech32 } from 'bech32'; // test-only: oracle for segwit addresses
import BIP32Factory from 'bip32';
import * as ecc from 'tiny-secp256k1';
import { describe, expect, it } from 'vitest';
import { keypadPress, validateSendForm } from './components/modals/sendForm.js';
import { CHAIN_IDS, CHAINS, type Chain } from './chains.js';
import { AddressError, decodeAddress, encodeAddress, p2trScript } from './grs/address.js';
import { parseAmount } from './grs/amount.js';
import { accountXpub, accountXpubs, deriveOutput, derivePrivateKey, mnemonicToSeed, type AccountKind } from './grs/keys.js';
import { buildPaymentUri, buildShareLink, parsePaymentText, schemeChain } from './grs/uri.js';
import { defaultFeeRate, normalizeFeeRate } from './wallet/send.js';

const { grs, btc, ltc, doge } = CHAINS;
// The public BIP39 test mnemonic; it holds nothing.
const seed = mnemonicToSeed('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
const address = (chain: Chain, kind: AccountKind, branch: 0 | 1 = 0, index = 0) =>
	deriveOutput(chain, accountXpub(chain, seed, kind), kind, branch, index).address;

describe('published derivation vectors (Bitcoin)', () => {
	// BIP84, "Test vectors".
	it('BIP84', () => {
		expect(address(btc, 'p2wpkh')).toBe('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
		expect(address(btc, 'p2wpkh', 0, 1)).toBe('bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g');
		expect(address(btc, 'p2wpkh', 1, 0)).toBe('bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el');
	});
	// BIP86, "Test vectors".
	it('BIP86', () => {
		expect(address(btc, 'p2tr')).toBe('bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr');
		expect(address(btc, 'p2tr', 0, 1)).toBe('bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh');
		expect(address(btc, 'p2tr', 1, 0)).toBe('bc1p3qkhfews2uk44qtvauqyr2ttdsw7svhkl9nkm9s9c3x4ax5h60wqwruhk7');
	});
	// BIP49 and BIP44 mainnet addresses of the same mnemonic, as published by the common BIP39 tools.
	it('BIP49 and BIP44', () => {
		expect(address(btc, 'p2sh-p2wpkh')).toBe('37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf');
		expect(address(btc, 'p2pkh')).toBe('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA');
	});
});

/**
 * Oracle for Litecoin and Dogecoin, sharing no code with the implementation: BIP32 from `bip32` + tiny-secp256k1,
 * hashes from node:crypto, segwit encoding from `bech32`, and the version bytes written out here from each coin's
 * chainparams.
 */
const bip32 = BIP32Factory(ecc);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest();
const hash160 = (b: Uint8Array) => createHash('ripemd160').update(sha(b)).digest();
const check58 = (version: number, hash: Uint8Array) => {
	const payload = Buffer.concat([Buffer.from([version]), hash]);
	return base58.encode(Buffer.concat([payload, sha(sha(payload)).subarray(0, 4)]));
};
const PURPOSE: Record<AccountKind, number> = { p2pkh: 44, 'p2sh-p2wpkh': 49, p2wpkh: 84, p2tr: 86 };
function oracle(coin: { type: number; p2pkh: number; p2sh: number; hrp?: string }, kind: AccountKind, branch: number, index: number) {
	const node = bip32.fromSeed(Buffer.from(seed)).derivePath(`m/${PURPOSE[kind]}'/${coin.type}'/0'/${branch}/${index}`);
	const h = hash160(node.publicKey);
	if (kind === 'p2pkh') return check58(coin.p2pkh, h);
	if (kind === 'p2sh-p2wpkh') return check58(coin.p2sh, hash160(Buffer.concat([Buffer.from([0x00, 0x14]), h])));
	return bech32.encode(coin.hrp!, [0, ...bech32.toWords(h)]);
}

describe('Litecoin and Dogecoin derivation vs an independent oracle', () => {
	const LTC = { type: 2, p2pkh: 48, p2sh: 50, hrp: 'ltc' };
	const DOGE = { type: 3, p2pkh: 30, p2sh: 22 };
	const POSITIONS: [0 | 1, number][] = [
		[0, 0],
		[0, 1],
		[1, 0]
	];
	it.each(['p2wpkh', 'p2sh-p2wpkh', 'p2pkh'] as const)('ltc %s', (kind) => {
		for (const [branch, index] of POSITIONS) expect(address(ltc, kind, branch, index)).toBe(oracle(LTC, kind, branch, index));
	});
	it('doge p2pkh', () => {
		for (const [branch, index] of POSITIONS) expect(address(doge, 'p2pkh', branch, index)).toBe(oracle(DOGE, 'p2pkh', branch, index));
	});
	it('pins the first receive addresses', () => {
		expect(address(ltc, 'p2wpkh')).toBe(oracle(LTC, 'p2wpkh', 0, 0));
		expect(address(ltc, 'p2wpkh')).toBe('ltc1qjmxnz78nmc8nq77wuxh25n2es7rzm5c2rkk4wh');
		expect(address(ltc, 'p2pkh')).toBe('LUWPbpM43E2p7ZSh8cyTBEkvpHmr3cB8Ez');
		expect(address(doge, 'p2pkh')).toBe('DBus3bamQjgJULBJtYXpEzDWQRwF5iwxgC');
	});
});

describe('account kinds per coin', () => {
	it('Dogecoin has only p2pkh, for scanning, receiving and change', () => {
		expect([...doge.accountKinds]).toEqual(['p2pkh']);
		expect([...doge.receiveKinds]).toEqual(['p2pkh']);
		expect(doge.primaryKind).toBe('p2pkh');
		expect(Object.keys(accountXpubs(doge, seed))).toEqual(['p2pkh']);
		for (const kind of ['p2wpkh', 'p2tr', 'p2sh-p2wpkh'] as const) {
			expect(() => accountXpub(doge, seed, kind)).toThrow();
			expect(() => derivePrivateKey(doge, seed, kind, 0, 0)).toThrow();
		}
	});
	it('the segwit coins scan four kinds and receive with two', () => {
		for (const chain of [grs, btc, ltc]) {
			expect([...chain.accountKinds]).toEqual(['p2wpkh', 'p2tr', 'p2sh-p2wpkh', 'p2pkh']);
			expect([...chain.receiveKinds]).toEqual(['p2wpkh', 'p2sh-p2wpkh']);
			expect(chain.primaryKind).toBe('p2wpkh');
		}
	});
});

const errorCode = (fn: () => unknown): string => {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(AddressError);
		return (e as AddressError).code;
	}
	throw new Error('did not throw');
};

describe('addresses of one coin are refused by every other', () => {
	const own = (chain: Chain): string[] => {
		const list = chain.accountKinds.filter((k) => k !== 'p2tr').map((k) => address(chain, k));
		// Dogecoin has P2SH addresses (multisig) even though this wallet derives none.
		list.push(encodeAddress(chain, Uint8Array.from([0xa9, 0x14, ...new Uint8Array(20).fill(3), 0x87])));
		if (chain.hrp) {
			list.push(encodeAddress(chain, Uint8Array.from([0, 32, ...new Uint8Array(32).fill(4)])));
			list.push(encodeAddress(chain, p2trScript(deriveOutput(chain, accountXpub(chain, seed, 'p2tr'), 'p2tr', 0, 0).pubkey.slice(1))));
		}
		return list;
	};
	for (const from of CHAIN_IDS)
		it(from, () => {
			for (const text of own(CHAINS[from])) {
				expect(() => decodeAddress(CHAINS[from], text), text).not.toThrow();
				for (const to of CHAIN_IDS) {
					if (to === from) continue;
					expect(() => decodeAddress(CHAINS[to], text), `${from} ${text} on ${to}`).toThrow(AddressError);
					if (text.startsWith('ltc1') || text.startsWith('bc1') || text.startsWith('grs1'))
						expect(() => decodeAddress(CHAINS[to], text.toUpperCase())).toThrow(AddressError);
				}
			}
		});

	it("a '3...' address belongs to Bitcoin or Groestlcoin by its checksum, and never to Litecoin", () => {
		const b = address(btc, 'p2sh-p2wpkh');
		const g = address(grs, 'p2sh-p2wpkh');
		expect(b[0]).toBe('3');
		expect(g[0]).toBe('3');
		expect(errorCode(() => decodeAddress(grs, b))).toBe('address.checksum');
		expect(errorCode(() => decodeAddress(btc, g))).toBe('address.checksum');
		// Litecoin's legacy version 5 is byte for byte a Bitcoin address, so it is refused.
		expect(errorCode(() => decodeAddress(ltc, b))).toBe('address.network');
		expect(address(ltc, 'p2sh-p2wpkh')[0]).toBe('M');
	});

	it('refuses Litecoin MWEB addresses', () => {
		const mweb = scureBech32.encode('ltcmweb', scureBech32.toWords(new Uint8Array(66).fill(2)), 200);
		expect(mweb.startsWith('ltcmweb1')).toBe(true);
		for (const chain of Object.values(CHAINS)) expect(() => decodeAddress(chain, mweb)).toThrow(AddressError);
	});

	it('Dogecoin takes no bech32 address at all, not even one with its own name', () => {
		const made = bech32.encode('doge', [0, ...bech32.toWords(new Uint8Array(20))]);
		for (const text of [made, address(btc, 'p2wpkh'), address(ltc, 'p2wpkh')]) expect(() => decodeAddress(doge, text)).toThrow(AddressError);
		expect(() => encodeAddress(doge, Uint8Array.from([0, 20, ...new Uint8Array(20)]))).toThrow(AddressError);
	});
});

describe('taproot sending', () => {
	it('is allowed for Bitcoin and Litecoin, not for Groestlcoin', () => {
		for (const chain of [btc, ltc]) {
			const tr = address(chain, 'p2tr');
			expect(parsePaymentText(chain, tr)).toEqual({ address: tr });
		}
		expect(errorCode(() => parsePaymentText(grs, address(grs, 'p2tr')))).toBe('address.taprootSend');
	});
});

describe('payment URIs', () => {
	const SCHEMES = { grs: 'groestlcoin', btc: 'bitcoin', ltc: 'litecoin', doge: 'dogecoin' } as const;
	it.each(CHAIN_IDS)('%s round-trips through its own scheme and share link', (id) => {
		const chain = CHAINS[id];
		const a = address(chain, chain.primaryKind);
		const uri = buildPaymentUri(chain, a, 250_000_000n);
		expect(uri).toBe(`${SCHEMES[id]}:${a}?amount=2.5`);
		expect(schemeChain(uri)).toBe(chain);
		expect(parsePaymentText(chain, uri)).toEqual({ address: a, amount: 250_000_000n });
		expect(parsePaymentText(chain, uri.toUpperCase().replace(a.toUpperCase(), a).replace('?AMOUNT', '?amount'))).toEqual({
			address: a,
			amount: 250_000_000n
		});
		expect(parsePaymentText(chain, buildShareLink(chain, 'https://x.example', a))).toEqual({ address: a });
	});

	it("refuses another coin's URI as the wrong network, whatever address it carries", () => {
		for (const to of CHAIN_IDS)
			for (const from of CHAIN_IDS) {
				if (to === from) continue;
				const chain = CHAINS[from];
				const foreign = address(chain, chain.primaryKind);
				const mine = address(CHAINS[to], CHAINS[to].primaryKind);
				for (const text of [
					buildPaymentUri(chain, foreign, 1_000_000n),
					buildShareLink(chain, 'https://x.example', foreign),
					// A valid address of the coin being sent does not make another coin's request acceptable.
					buildPaymentUri(chain, mine)
				])
					expect(errorCode(() => parsePaymentText(CHAINS[to], text)), `${text} on ${to}`).toBe('address.network');
			}
	});

	it('knows no other scheme', () => {
		expect(schemeChain('ethereum:0x00')).toBeNull();
		expect(schemeChain('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu')).toBeNull();
		expect(schemeChain('constructor:x')).toBeNull();
	});
});

describe('amounts per coin', () => {
	it('parses up to the cap of the coin and no further', () => {
		for (const [chain, cap] of [
			[grs, 105_000_000n],
			[btc, 21_000_000n],
			[ltc, 84_000_000n],
			[doge, 10_000_000_000n]
		] as const) {
			expect(parseAmount(chain, cap.toString())).toBe(cap * 100_000_000n);
			expect(parseAmount(chain, `${cap}.00000001`)).toBeNull();
		}
	});

	it('the keypad takes as many whole digits as the cap has', () => {
		for (const [chain, digits] of [
			[grs, 9],
			[btc, 8],
			[ltc, 8],
			[doge, 11]
		] as const) {
			let value = '';
			for (let i = 0; i < 20; i++) value = keypadPress(chain, value, '1');
			expect(value).toBe('1'.repeat(digits));
		}
	});
});

describe('fee rates per coin', () => {
	it('dust limits', () => {
		expect([grs.dust, btc.dust, ltc.dust, doge.dust]).toEqual([546n, 546n, 5_460n, 1_000_000n]);
	});

	it('picks the highest of relay, estimate and floor, capped by the default ceiling', () => {
		// Groestlcoin asks for no estimate: the relay rate, capped at 20.
		expect(defaultFeeRate(grs, 3, null)).toBe(3);
		expect(defaultFeeRate(grs, 500, null)).toBe(20);
		expect(defaultFeeRate(btc, 1, null)).toBe(1);
		expect(defaultFeeRate(btc, 1, 12)).toBe(12);
		expect(defaultFeeRate(btc, 15, 12)).toBe(15);
		expect(defaultFeeRate(btc, 1, 100_000)).toBe(200);
		expect(defaultFeeRate(ltc, 1, 100_000)).toBe(50);
		expect(defaultFeeRate(doge, 100, null)).toBe(1_000);
		expect(defaultFeeRate(doge, 2_000, null)).toBe(2_000);
		expect(defaultFeeRate(doge, 100_000, null)).toBe(5_000);
	});

	it('never lets a Dogecoin payment go below the relay minimum', () => {
		expect(normalizeFeeRate(doge, 1)).toBe(100);
		expect(normalizeFeeRate(doge, 100_000)).toBe(100_000);
		expect(() => normalizeFeeRate(doge, 100_001)).toThrow();
		const form = (chain: Chain, feeRateText: string) =>
			validateSendForm({ chain, addressText: address(chain, chain.primaryKind), amountText: '1', isMax: false, feeRateText });
		expect(form(doge, '99').errors.feeRate).toBe('send.feeRate');
		expect(form(doge, '100').feeRate).toBe(100);
		expect(form(doge, '100001').errors.feeRate).toBe('send.feeRate');
		expect(form(btc, '1').feeRate).toBe(1);
		expect(form(btc, '1001').errors.feeRate).toBe('send.feeRate');
	});
});
