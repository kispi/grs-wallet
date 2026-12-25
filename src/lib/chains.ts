/**
 * The four coins this wallet holds. Every function in the crypto, URI and discovery layers takes a `Chain` as an
 * argument; there is no global "current chain", so a forgotten one is a type error and not a wrong address.
 */
import { DEFAULT_SERVER } from './backend/types.js';
import { blockHash, doubleSha256, doubleSha256BlockHash, doubleSha256Checksum, groestlChecksum, sha256 } from './grs/hash.js';
import type { AccountKind } from './grs/keys.js';
import { GENESIS_HASH, GRS, TAPROOT_RECEIVE, TAPROOT_SEND } from './grs/params.js';

export type ChainId = 'grs' | 'btc' | 'ltc' | 'doge';
/** In the order the tabs show them. */
export const CHAIN_IDS: readonly ChainId[] = ['btc', 'ltc', 'doge', 'grs'];
/** The coin shown until the person picks one. */
export const DEFAULT_COIN: ChainId = CHAIN_IDS[0];

/** Fee rates are in sat/vB (the coin's smallest unit per virtual byte). */
export interface FeeLimits {
	/** Lowest rate a person may type; a typed rate below it is refused, a passed one is raised to it. */
	readonly min: number;
	/** Lowest rate the wallet picks by itself. */
	readonly floor: number;
	/** Highest rate the wallet picks by itself, whatever the server says. A higher typed rate draws a warning. */
	readonly defaultCeiling: number;
	/** Highest rate at all, typed or claimed by a server as its relay minimum. */
	readonly max: number;
	/** `blockchain.estimatefee` target in blocks; null when the server's estimate is not used. */
	readonly estimateTarget: number | null;
}

export interface Chain {
	readonly id: ChainId;
	readonly ticker: string;
	/** This coin at the two price services (see `prices.svelte.ts`). */
	readonly priceIds: { readonly gecko: string; readonly paprika: string };
	/** BIP21 scheme, without the colon. */
	readonly uriScheme: string;
	/** Bech32 human-readable part; null on a chain without segwit. */
	readonly hrp: string | null;
	/** SLIP-44 coin type in the derivation path. */
	readonly coinType: number;
	/** Base58 version bytes. */
	readonly p2pkh: number;
	readonly p2sh: number;
	/** Block hash of block 0, in display (byte-reversed) order. */
	readonly genesisHash: string;
	/** 4-byte base58check checksum. */
	readonly checksum: (payload: Uint8Array) => Uint8Array;
	/** The hash behind txids, legacy sighashes and every hash of BIP143. */
	readonly txHash: (data: Uint8Array) => Uint8Array;
	/** Block hash of an 80-byte header, in display order. */
	readonly headerHash: (header: Uint8Array) => string;
	/** Headers from the server may carry merged-mining data after the first 80 bytes. */
	readonly auxpowHeaders: boolean;
	/** Raw transactions may carry an MWEB extension (flag 0x08). */
	readonly mweb: boolean;
	/** Account kinds that exist on this chain: all of them are scanned and can be spent. */
	readonly accountKinds: readonly AccountKind[];
	/** Kinds offered for new receive addresses. */
	readonly receiveKinds: readonly AccountKind[];
	/** Kind of change outputs and of the default receive address. */
	readonly primaryKind: AccountKind;
	/** Whether payments to p2tr addresses are allowed. */
	readonly taprootSend: boolean;
	/** Smallest output the wallet creates. */
	readonly dust: bigint;
	/** Largest amount that parses: the supply cap, or the consensus money range where there is no cap. */
	readonly maxAmount: bigint;
	readonly fee: FeeLimits;
	/** Most requests in flight at once during a sync. A sync is round trips, so this decides how long it takes. */
	readonly maxInFlight: number;
	/** Built-in servers in the order they are tried. */
	readonly servers: readonly string[];
	/** URL prefixes; only links are made, nothing is fetched. */
	readonly explorer: { readonly tx: string; readonly address: string };
}

const COIN = 100_000_000n;
const SEGWIT_KINDS: readonly AccountKind[] = ['p2wpkh', 'p2tr', 'p2sh-p2wpkh', 'p2pkh'];
const SEGWIT_RECEIVE: readonly AccountKind[] = ['p2wpkh', 'p2sh-p2wpkh'];
const cipig = (port: number): readonly string[] => [`wss://electrum1.cipig.net:${port}`, `wss://electrum2.cipig.net:${port}`];

export const CHAINS: Readonly<Record<ChainId, Chain>> = {
	grs: {
		id: 'grs',
		ticker: 'GRS',
		priceIds: { gecko: 'groestlcoin', paprika: 'grs-groestlcoin' },
		uriScheme: 'groestlcoin',
		hrp: GRS.hrp,
		coinType: GRS.coinType,
		p2pkh: GRS.p2pkh,
		p2sh: GRS.p2sh,
		genesisHash: GENESIS_HASH,
		checksum: groestlChecksum,
		// Groestlcoin hashes transactions with a single SHA-256.
		txHash: sha256,
		headerHash: blockHash,
		auxpowHeaders: false,
		mweb: false,
		accountKinds: SEGWIT_KINDS,
		receiveKinds: TAPROOT_RECEIVE ? ['p2wpkh', 'p2tr', 'p2sh-p2wpkh'] : SEGWIT_RECEIVE,
		primaryKind: 'p2wpkh',
		taprootSend: TAPROOT_SEND,
		dust: 546n,
		maxAmount: 105_000_000n * COIN,
		fee: { min: 1, floor: 1, defaultCeiling: 20, max: 1_000, estimateTarget: null },
		// Lower than the others: every user of the relay shares its one address at the public servers behind it.
		maxInFlight: 20,
		servers: [DEFAULT_SERVER],
		explorer: { tx: 'https://blockbook.groestlcoin.org/tx/', address: 'https://blockbook.groestlcoin.org/address/' }
	},
	btc: {
		id: 'btc',
		ticker: 'BTC',
		priceIds: { gecko: 'bitcoin', paprika: 'btc-bitcoin' },
		uriScheme: 'bitcoin',
		hrp: 'bc',
		coinType: 0,
		p2pkh: 0,
		p2sh: 5,
		genesisHash: '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f',
		checksum: doubleSha256Checksum,
		txHash: doubleSha256,
		headerHash: doubleSha256BlockHash,
		auxpowHeaders: false,
		mweb: false,
		accountKinds: SEGWIT_KINDS,
		receiveKinds: SEGWIT_RECEIVE,
		primaryKind: 'p2wpkh',
		taprootSend: true,
		dust: 546n,
		maxAmount: 21_000_000n * COIN,
		fee: { min: 1, floor: 1, defaultCeiling: 200, max: 1_000, estimateTarget: 3 },
		maxInFlight: 40,
		servers: [...cipig(30000), 'wss://fulcrum.grey.pw:50004'],
		explorer: { tx: 'https://mempool.space/tx/', address: 'https://mempool.space/address/' }
	},
	ltc: {
		id: 'ltc',
		ticker: 'LTC',
		priceIds: { gecko: 'litecoin', paprika: 'ltc-litecoin' },
		uriScheme: 'litecoin',
		hrp: 'ltc',
		coinType: 2,
		p2pkh: 48,
		// Only version 50 ("M..."). The legacy version 5 ("3...") cannot be told apart from Bitcoin, so it is refused.
		p2sh: 50,
		genesisHash: '12a765e31ffd4059bada1e25190f6e98c99d9714d334efa41a195a7e7e04bfe2',
		checksum: doubleSha256Checksum,
		txHash: doubleSha256,
		headerHash: doubleSha256BlockHash,
		auxpowHeaders: false,
		mweb: true,
		accountKinds: SEGWIT_KINDS,
		receiveKinds: SEGWIT_RECEIVE,
		primaryKind: 'p2wpkh',
		taprootSend: true,
		dust: 5_460n,
		maxAmount: 84_000_000n * COIN,
		fee: { min: 1, floor: 1, defaultCeiling: 50, max: 1_000, estimateTarget: 3 },
		maxInFlight: 40,
		servers: cipig(30063),
		explorer: { tx: 'https://litecoinspace.org/tx/', address: 'https://litecoinspace.org/address/' }
	},
	doge: {
		id: 'doge',
		ticker: 'DOGE',
		priceIds: { gecko: 'dogecoin', paprika: 'doge-dogecoin' },
		uriScheme: 'dogecoin',
		hrp: null,
		coinType: 3,
		p2pkh: 30,
		p2sh: 22,
		genesisHash: '1a91e3dace36e2be3bf030a65679fe821aa1d6ef92e7c9902eb318182c355691',
		checksum: doubleSha256Checksum,
		txHash: doubleSha256,
		headerHash: doubleSha256BlockHash,
		auxpowHeaders: true,
		mweb: false,
		// No segwit at all.
		accountKinds: ['p2pkh'],
		receiveKinds: ['p2pkh'],
		primaryKind: 'p2pkh',
		taprootSend: false,
		// 0.01 DOGE: the network penalises smaller outputs.
		dust: 1_000_000n,
		// No supply cap; this is Dogecoin Core's MAX_MONEY, the most one transaction can move.
		maxAmount: 10_000_000_000n * COIN,
		// 100 sat/vB is the relay minimum (0.001 DOGE/kB), 1000 the recommended rate. The servers' estimates are nonsense.
		fee: { min: 100, floor: 1_000, defaultCeiling: 5_000, max: 100_000, estimateTarget: null },
		maxInFlight: 40,
		servers: cipig(30060),
		explorer: { tx: 'https://dogechain.info/tx/', address: 'https://dogechain.info/address/' }
	}
};

export const isChainId = (v: unknown): v is ChainId => typeof v === 'string' && (CHAIN_IDS as readonly string[]).includes(v);
