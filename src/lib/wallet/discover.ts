import { bytesToHex as hex, hexToBytes as fromHex } from '@noble/hashes/utils.js';
import { BackendError, type ChainBackend } from '../backend/types.js';
import type { Chain } from '../chains.js';
import { encodeAddress } from '../grs/address.js';
import { ACCOUNT_KINDS, deriveOutput, type AccountKind, type Xpubs } from '../grs/keys.js';
import type { Utxo } from '../grs/coinselect.js';
import { parseTx, type Tx } from '../grs/tx.js';

/** One output of a history transaction, as shown in its details. */
export interface HistoryOutput {
	vout: number;
	/** Null when the script has no address form (e.g. OP_RETURN). */
	address: string | null;
	value: bigint;
	/** Pays this wallet. */
	own: boolean;
	/** Ours and still unspent: the coins sit at this address right now. */
	held: boolean;
}

export interface HistoryItem {
	txid: string;
	/** 0 while unconfirmed. */
	height: number;
	/** Block time (unix seconds); null while unconfirmed. */
	time: number | null;
	/** Positive = received, negative = sent. */
	delta: bigint;
	/**
	 * Our own outputs, plus everyone else's when we funded the transaction (the recipients). Someone else's
	 * other outputs are left out: a payout can have hundreds. Empty in snapshots stored before this existed.
	 */
	outputs: HistoryOutput[];
}

export interface Snapshot {
	utxos: Utxo[];
	history: HistoryItem[];
	nextIndex: Record<AccountKind, { receive: number; change: number }>;
	confirmed: bigint;
	pending: bigint;
	syncedAt: number;
}

export const GAP_LIMIT = 20;
/** The live Electrum server throttles bursts, so at most this many requests are ever in flight. */
export const MAX_IN_FLIGHT = 4;
/** Hard ceiling on the index scanned per chain; beyond it the server is treated as lying. */
export const MAX_SCAN_INDEX = 1000;
/** More transactions than this on one script is not believable, and fetching them would stall the device. */
export const MAX_HISTORY_PER_SCRIPT = 1000;

/** Transactions and block times never change once fetched, so they can be kept across runs. */
export interface DiscoverCache {
	txs: Map<string, Tx>;
	times: Map<number, number>;
}
export const newDiscoverCache = (): DiscoverCache => ({ txs: new Map(), times: new Map() });

function limiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
	let active = 0;
	const queue: (() => void)[] = [];
	const release = () => {
		active--;
		queue.shift()?.();
	};
	return async <T>(fn: () => Promise<T>) => {
		if (active >= max) await new Promise<void>((r) => queue.push(r));
		active++;
		try {
			return await fn();
		} finally {
			release();
		}
	};
}

/** Fetches (cached) and parses a transaction; the backend has already checked the bytes hash to `id`. */
export async function fetchTx(
	chain: Chain,
	backend: ChainBackend,
	id: string,
	cache: DiscoverCache,
	limit: <T>(fn: () => Promise<T>) => Promise<T> = (fn) => fn()
): Promise<Tx> {
	const hit = cache.txs.get(id);
	if (hit) return hit;
	const raw = await limit(() => backend.getTransaction(id));
	let tx: Tx;
	try {
		tx = parseTx(chain, raw);
	} catch {
		throw new BackendError('backend.badData', 'unparseable transaction');
	}
	cache.txs.set(id, tx);
	return tx;
}

function addressOf(chain: Chain, script: Uint8Array): string | null {
	try {
		return encodeAddress(chain, script);
	} catch {
		return null;
	}
}

interface Own {
	kind: AccountKind;
	branch: 0 | 1;
	index: number;
	script: Uint8Array;
}

export async function discover(
	chain: Chain,
	backend: ChainBackend,
	xpubs: Xpubs,
	cache: DiscoverCache = newDiscoverCache()
): Promise<Snapshot> {
	const limit = limiter(MAX_IN_FLIGHT);
	const own = new Map<string, Own>(); // script hex -> where it came from
	const historyByTx = new Map<string, number>(); // txid -> height (0 = unconfirmed)
	const nextIndex = Object.fromEntries(
		ACCOUNT_KINDS.map((k) => [k, { receive: 0, change: 0 }])
	) as Snapshot['nextIndex'];
	const utxoLists: Utxo[][] = [];

	async function scanLane(kind: AccountKind, branch: 0 | 1): Promise<void> {
		const xpub = xpubs[kind];
		if (!xpub) throw new Error('wallet.corrupt');
		let scanned = 0;
		let lastUsed = -1;
		// Each round fetches every index the gap rule currently requires; finding a used one widens the target.
		while (scanned < lastUsed + 1 + GAP_LIMIT) {
			const target = lastUsed + 1 + GAP_LIMIT;
			if (target > MAX_SCAN_INDEX) throw new BackendError('backend.badData', 'scan beyond index limit');
			const indexes = Array.from({ length: target - scanned }, (_, i) => scanned + i);
			scanned = target;
			await Promise.all(
				indexes.map(async (index) => {
					const { script } = deriveOutput(chain, xpub, kind, branch, index);
					own.set(hex(script), { kind, branch, index, script });
					const hist = await limit(() => backend.getHistory(script));
					if (hist.length === 0) return;
					if (hist.length > MAX_HISTORY_PER_SCRIPT)
						throw new BackendError('backend.badData', 'history too long');
					// Used only if a hash-checked transaction really pays this script (a spend implies an earlier
					// receive, which is in the same history), so the server cannot widen the scan with unrelated txids.
					const txs = await Promise.all(hist.map((h) => fetchTx(chain, backend, h.txid.toLowerCase(), cache, limit)));
					const want = hex(script);
					if (!txs.some((t) => t.outs.some((o) => hex(o.script) === want))) return;
					lastUsed = Math.max(lastUsed, index);
					for (const h of hist) historyByTx.set(h.txid.toLowerCase(), Math.max(0, h.height));
					const unspent = await limit(() => backend.listUnspent(script));
					utxoLists.push(
						unspent.map((u) => ({
							txid: u.txid.toLowerCase(),
							vout: u.vout,
							value: u.value,
							script,
							kind,
							chain: branch,
							index,
							height: Math.max(0, u.height)
						}))
					);
				})
			);
		}
		const key = branch === 0 ? 'receive' : 'change';
		nextIndex[kind][key] = lastUsed + 1;
	}

	await Promise.all(chain.accountKinds.flatMap((k) => ([0, 1] as const).map((b) => scanLane(k, b))));

	await Promise.all([...historyByTx.keys()].map((id) => fetchTx(chain, backend, id, cache, limit)));

	// Outputs that pay us, so inputs spending them can be recognised without further lookups.
	const ownOutputs = new Map<string, bigint>();
	for (const id of historyByTx.keys())
		cache.txs.get(id)!.outs.forEach((o, vout) => {
			if (own.has(hex(o.script))) ownOutputs.set(`${id}:${vout}`, o.value);
		});
	const isOwnInput = (i: { txid: string; vout: number }): boolean => ownOutputs.has(`${i.txid}:${i.vout}`);

	const heights = new Set([...historyByTx.values()].filter((h) => h > 0));
	await Promise.all(
		[...heights]
			.filter((h) => !cache.times.has(h))
			.map(async (h) => {
				cache.times.set(h, await limit(() => backend.getBlockTime(h)));
			})
	);

	const listed = new Map<string, Utxo>();
	for (const u of utxoLists.flat()) listed.set(`${u.txid}:${u.vout}`, u);
	// The server only nominates outpoints; value and script come from the hash-checked transaction, and anything
	// that transaction does not back up is dropped, so a lying server cannot inflate the balance.
	const verified = await Promise.all(
		[...listed.values()].map(async (u): Promise<Utxo | null> => {
			let tx: Tx;
			try {
				tx = await fetchTx(chain, backend, u.txid, cache, limit);
			} catch (e) {
				if (e instanceof BackendError && e.code === 'backend.badData') return null;
				throw e;
			}
			const out = tx.outs[u.vout];
			if (!out || hex(out.script) !== hex(u.script)) return null;
			return { ...u, value: out.value };
		})
	);
	const byOutpoint = new Map<string, Utxo>();
	for (const u of verified) if (u) byOutpoint.set(`${u.txid}:${u.vout}`, u);

	const history: HistoryItem[] = [...historyByTx].map(([id, height]) => {
		const tx = cache.txs.get(id)!;
		const funded = tx.ins.some(isOwnInput);
		let delta = 0n;
		const outputs: HistoryOutput[] = [];
		tx.outs.forEach((o, vout) => {
			const mine = own.has(hex(o.script));
			if (mine) delta += o.value;
			if (mine || funded)
				outputs.push({ vout, address: addressOf(chain, o.script), value: o.value, own: mine, held: mine && byOutpoint.has(`${id}:${vout}`) });
		});
		for (const i of tx.ins) delta -= ownOutputs.get(`${i.txid}:${i.vout}`) ?? 0n;
		return { txid: id, height, time: height > 0 ? cache.times.get(height)! : null, delta, outputs };
	});
	// Unconfirmed first, then newest block first.
	history.sort((a, b) => (b.height === 0 ? Infinity : b.height) - (a.height === 0 ? Infinity : a.height));

	const utxos: Utxo[] = [];
	let confirmed = 0n;
	let pending = 0n;
	for (const u of byOutpoint.values()) {
		if (u.height > 0) {
			utxos.push(u);
			confirmed += u.value;
			continue;
		}
		// Unconfirmed: spendable only if it is our own change from a transaction funded entirely by us.
		const tx = cache.txs.get(u.txid);
		if (u.chain === 1 && tx && tx.ins.every(isOwnInput)) utxos.push(u);
		else pending += u.value;
	}

	return { utxos, history, nextIndex, confirmed, pending, syncedAt: Date.now() };
}

/** JSON-safe form (bigint and bytes become strings) for storage. */
export function snapshotToJson(s: Snapshot): unknown {
	return {
		...s,
		utxos: s.utxos.map((u) => ({ ...u, value: u.value.toString(), script: hex(u.script) })),
		history: s.history.map((h) => ({
			...h,
			delta: h.delta.toString(),
			outputs: h.outputs.map((out) => ({ ...out, value: out.value.toString() }))
		})),
		confirmed: s.confirmed.toString(),
		pending: s.pending.toString()
	};
}

/** Inverse of snapshotToJson; null for anything that does not look like one. */
export function snapshotFromJson(v: unknown): Snapshot | null {
	try {
		const o = v as Record<string, any>;
		const nextIndex = {} as Snapshot['nextIndex'];
		for (const k of ACCOUNT_KINDS) {
			const n = o.nextIndex[k];
			if (!Number.isSafeInteger(n.receive) || !Number.isSafeInteger(n.change)) return null;
			nextIndex[k] = { receive: n.receive, change: n.change };
		}
		const utxos: Utxo[] = o.utxos.map((u: Record<string, any>) => {
			if (!ACCOUNT_KINDS.includes(u.kind) || (u.chain !== 0 && u.chain !== 1)) throw new Error('kind');
			return {
				txid: String(u.txid),
				vout: Number(u.vout),
				value: BigInt(u.value),
				script: fromHex(String(u.script)),
				kind: u.kind,
				chain: u.chain,
				index: Number(u.index),
				height: Number(u.height)
			};
		});
		const history: HistoryItem[] = o.history.map((h: Record<string, any>) => ({
			txid: String(h.txid),
			height: Number(h.height),
			time: h.time === null ? null : Number(h.time),
			delta: BigInt(h.delta),
			outputs: (h.outputs ?? []).map((out: Record<string, any>) => ({
				vout: Number(out.vout),
				address: out.address === null ? null : String(out.address),
				value: BigInt(out.value),
				own: out.own === true,
				held: out.held === true
			}))
		}));
		return {
			utxos,
			history,
			nextIndex,
			confirmed: BigInt(o.confirmed),
			pending: BigInt(o.pending),
			syncedAt: Number(o.syncedAt)
		};
	} catch {
		return null;
	}
}
