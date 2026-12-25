/**
 * The wallet store: one vault (one mnemonic, one password) and, per coin, a separate connection, snapshot, cache and
 * pending payment. The `wallet` getters show the selected coin.
 *
 * Storage. `vault` is shared. Each coin has `xpubs`, `snapshot` and `pendingBroadcast`: Groestlcoin under exactly
 * those keys (the format from before there were other coins), the others under `<key>:<coin>`.
 */
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { createElectrumBackend } from '../backend/electrum.js';
import {
	BackendError,
	type ChainBackend,
	type ConnectionStatus
} from '../backend/types.js';
import { CHAIN_IDS, CHAINS, DEFAULT_COIN, type Chain, type ChainId } from '../chains.js';
import { SendError } from '../grs/coinselect.js';
import { accountXpubs, deriveOutput, mnemonicToSeed, parseMnemonic, type AccountKind, type Xpubs } from '../grs/keys.js';
import { parseTx, txid, type Tx } from '../grs/tx.js';
import { settings } from '../settings.svelte.js';
import { storage } from '../storage.js';
import { decryptMnemonic, encryptMnemonic, type VaultRecord } from '../vault.js';
import {
	discover,
	fetchTx,
	newDiscoverCache,
	snapshotFromJson,
	snapshotToJson,
	type DiscoverCache,
	type Snapshot
} from './discover.js';
import { buildDraft, checkDraft, cloneDraft, defaultFeeRate, nextChangeScript, signDraft, type Draft } from './send.js';

const SEND_LOCK = 'grs-wallet-send';

/** The storage key of a coin. Groestlcoin keeps the bare names, so existing wallets open untouched. */
const storeKey = (name: 'xpubs' | 'snapshot' | 'pendingBroadcast', id: ChainId): string =>
	id === 'grs' ? name : `${name}:${id}`;

/** Written before broadcasting so an unanswered broadcast can be finished or confirmed on the next refresh. */
interface PendingBroadcast {
	txid: string;
	/** Signed transaction, hex. */
	raw: string;
	outpoints: string[];
}

/**
 * The account xpubs of a coin other than GRS, tied to the vault they were derived from. An app version from before
 * there were other coins replaces the vault without knowing these keys; what it leaves behind must never be shown as
 * the new wallet's addresses.
 */
interface StoredXpubs {
	/** `ciphertext` of the vault (unique per encryption). */
	vault: string;
	xpubs: Xpubs;
}

export interface WalletDeps {
	createBackend(chain: Chain, servers: readonly string[]): ChainBackend;
}

export class WalletError extends Error {
	code: 'wallet.corrupt' | 'wallet.changed';
	constructor(code: 'wallet.corrupt' | 'wallet.changed') {
		super(code);
		this.name = 'WalletError';
		this.code = code;
	}
}

const isXpubs = (chain: Chain, v: unknown): v is Xpubs =>
	typeof v === 'object' && v !== null && chain.accountKinds.every((k) => typeof (v as Xpubs)[k] === 'string');

const isStoredFor = (chain: Chain, vault: VaultRecord, v: unknown): v is StoredXpubs =>
	typeof v === 'object' &&
	v !== null &&
	typeof (v as StoredXpubs).vault === 'string' &&
	(v as StoredXpubs).vault === vault.ciphertext &&
	isXpubs(chain, (v as StoredXpubs).xpubs);

const sameXpubs = (chain: Chain, a: Xpubs, b: Xpubs): boolean => chain.accountKinds.every((k) => a[k] === b[k]);

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The account xpubs of every coin. */
function deriveAll(seed: Uint8Array): Record<ChainId, Xpubs> {
	return Object.fromEntries(CHAIN_IDS.map((id) => [id, accountXpubs(CHAINS[id], seed)])) as Record<ChainId, Xpubs>;
}

/** Everything that belongs to one coin. */
class Coin {
	readonly chain: Chain;
	connection = $state<ConnectionStatus>('connecting');
	snapshot = $state.raw<Snapshot | null>(null);
	/** True once a discover has completed in this session; a snapshot loaded from storage is display-only. */
	synced = $state(false);
	/** Why the latest refresh failed (null while none has, or after one worked). Lets the screens offer a retry. */
	syncError = $state.raw<unknown>(null);
	/** Null while this coin has not been turned on for the stored vault. */
	xpubs = $state.raw<Xpubs | null>(null);
	backend: ChainBackend | null = null;
	cache: DiscoverCache = newDiscoverCache();
	/** Bumped whenever the wallet or the server is replaced, so a refresh from before cannot write into the new state. */
	generation = 0;
	refreshing: Promise<void> | null = null;
	refreshAgain = false;
	/** Outpoints this session has spent (or may have): hidden from the snapshot until a refresh shows the spend. */
	spent = new Set<string>();

	constructor(chain: Chain) {
		this.chain = chain;
	}

	/** Nothing the old server said may count from here on. */
	resetSync(): void {
		this.generation++;
		this.synced = false;
		this.syncError = null;
		this.cache = newDiscoverCache();
	}

	disconnect(): void {
		this.backend?.close();
		this.backend = null;
	}

	/** Drops everything this session knows about the coin's wallet (after a wipe or replace). */
	forget(xpubs: Xpubs | null): void {
		this.xpubs = xpubs;
		this.snapshot = null;
		this.spent.clear();
		this.cache = newDiscoverCache();
	}
}

class Wallet {
	#phase = $state<'loading' | 'empty' | 'ready'>('loading');
	#sending = $state(false);
	#active = $state<ChainId>(DEFAULT_COIN);

	#deps: WalletDeps;
	#coins: Record<ChainId, Coin> = {
		grs: new Coin(CHAINS.grs),
		btc: new Coin(CHAINS.btc),
		ltc: new Coin(CHAINS.ltc),
		doge: new Coin(CHAINS.doge)
	};
	#vault: VaultRecord | null = null;
	/** Lock names held by this tab, where Web Locks are missing. */
	#localLocks = new Set<string>();

	constructor(deps: WalletDeps) {
		this.#deps = deps;
	}

	get #coin(): Coin {
		return this.#coins[this.#active];
	}

	get phase() {
		return this.#phase;
	}
	/** The selected coin. */
	get chain(): Chain {
		return CHAINS[this.#active];
	}
	/** Whether the selected coin is turned on. A wallet from before there were other coins has only GRS. */
	get enabled(): boolean {
		return this.#coin.xpubs !== null;
	}
	get connection() {
		return this.#coin.connection;
	}
	get snapshot() {
		return this.#coin.snapshot;
	}
	/** True once a sync has completed in this session (a snapshot restored from storage does not count). */
	get synced() {
		return this.#coin.synced;
	}
	get syncError() {
		return this.#coin.syncError;
	}
	get sending() {
		return this.#sending;
	}

	/** Whether an earlier payment of any coin was left unresolved. Wiping or replacing the wallet forgets it. */
	async hasPendingSend(): Promise<boolean> {
		const records = await Promise.all(CHAIN_IDS.map((id) => storage.get(storeKey('pendingBroadcast', id))));
		return records.some((r) => r !== undefined);
	}

	async init(): Promise<void> {
		settings.load();
		this.#active = settings.coin;
		const [vault, xpubs, snap] = await Promise.all([
			storage.get<VaultRecord>('vault'),
			storage.get<unknown>('xpubs'),
			storage.get<unknown>('snapshot')
		]);
		if (!vault) {
			this.#phase = 'empty';
			return;
		}
		if (!isXpubs(CHAINS.grs, xpubs)) throw new Error('wallet.corrupt');
		this.#vault = vault;
		this.#coins.grs.xpubs = xpubs;
		this.#coins.grs.snapshot = snapFrom(snap);
		for (const id of CHAIN_IDS) {
			if (id === 'grs') continue;
			const stored = await storage.get<unknown>(storeKey('xpubs', id));
			if (!isStoredFor(CHAINS[id], vault, stored)) continue;
			this.#coins[id].snapshot = snapFrom(await storage.get(storeKey('snapshot', id)));
			this.#coins[id].xpubs = stored.xpubs;
		}
		// A wallet from before there were other coins opens on the one it has.
		if (!this.#coin.xpubs) this.#active = 'grs';
		this.#phase = 'ready';
		this.#connect(this.#coin);
	}

	/** Shows another coin, connecting to it the first time. It stays connected afterwards. */
	selectChain(id: ChainId): void {
		if (id === this.#active) return;
		this.#active = id;
		settings.coin = id;
		if (this.#phase !== 'ready') return;
		const coin = this.#coins[id];
		if (coin.backend) void this.#refresh(coin).catch(() => {});
		else this.#connect(coin);
	}

	/** Turns on the coins a wallet from an older version does not have yet. */
	async enableCoins(password: string): Promise<void> {
		const vault = this.#vault;
		if (!vault) throw new Error('wallet.empty');
		const mnemonic = await decryptMnemonic(vault, password);
		const seed = mnemonicToSeed(mnemonic);
		let derived: Record<ChainId, Xpubs>;
		try {
			derived = deriveAll(seed);
		} finally {
			seed.fill(0);
		}
		await this.#exclusive(async () => {
			const [storedVault, grsXpubs] = await Promise.all([
				storage.get<VaultRecord>('vault'),
				storage.get<unknown>('xpubs')
			]);
			// Another tab may have replaced or wiped the wallet since this one loaded it.
			if (this.#vault !== vault || storedVault?.ciphertext !== vault.ciphertext) throw new WalletError('wallet.changed');
			// The seed must reproduce the addresses this wallet has been showing.
			if (!isXpubs(CHAINS.grs, grsXpubs) || !sameXpubs(CHAINS.grs, grsXpubs, derived.grs))
				throw new WalletError('wallet.corrupt');
			for (const id of CHAIN_IDS) {
				const coin = this.#coins[id];
				if (coin.xpubs) continue;
				const old = await storage.get<unknown>(storeKey('xpubs', id));
				// Another tab may have turned the coin on already; then its records are current and are left alone.
				if (!isStoredFor(CHAINS[id], vault, old) || !sameXpubs(CHAINS[id], old.xpubs, derived[id])) {
					await storage.delete(storeKey('snapshot', id));
					// Left by a wallet that has since been replaced: its unsent payment goes with it.
					if (old !== undefined) await storage.delete(storeKey('pendingBroadcast', id));
					const record: StoredXpubs = { vault: vault.ciphertext, xpubs: derived[id] };
					await storage.set(storeKey('xpubs', id), record);
				}
				coin.xpubs = derived[id];
			}
		});
		if (!this.#coin.backend) this.#connect(this.#coin);
	}

	/** New wallet or restore alike. Replaces any existing vault. */
	async create(mnemonic: string, password: string): Promise<void> {
		const normalized = parseMnemonic(mnemonic);
		const seed = mnemonicToSeed(normalized);
		let xpubs: Record<ChainId, Xpubs>;
		let vault: VaultRecord;
		try {
			xpubs = deriveAll(seed);
			vault = await encryptMnemonic(normalized, password);
		} finally {
			seed.fill(0);
		}
		// A wallet that can still be read must not be replaced under a payment that is being sent or unresolved.
		// A corrupt one (no usable vault or xpubs) can always be replaced; that is how it gets repaired.
		const replace = async () => {
			for (const id of CHAIN_IDS) {
				this.#coins[id].resetSync();
				this.#coins[id].disconnect();
			}
			// Replace in an order where a crash can never leave new xpubs beside an old vault (or the reverse): the old
			// xpubs go first, so a half-finished replace reads as "xpubs missing" (init reports corruption) and never
			// as a wallet whose displayed addresses belong to a different seed.
			for (const id of CHAIN_IDS) {
				await storage.delete(storeKey('snapshot', id));
				await storage.delete(storeKey('pendingBroadcast', id));
				await storage.delete(storeKey('xpubs', id));
			}
			await storage.set('vault', vault);
			// The GRS xpubs go last: until they are there the wallet reads as incomplete.
			for (const id of CHAIN_IDS) {
				if (id === 'grs') continue;
				const record: StoredXpubs = { vault: vault.ciphertext, xpubs: xpubs[id] };
				await storage.set(storeKey('xpubs', id), record);
			}
			await storage.set('xpubs', xpubs.grs);
			this.#vault = vault;
			for (const id of CHAIN_IDS) this.#coins[id].forget(xpubs[id]);
			this.#phase = 'ready';
		};
		if (this.#vault && this.#coins.grs.xpubs) await this.#exclusive(replace);
		else await replace();
		this.#connect(this.#coin);
	}

	receiveAddress(kind: AccountKind): string {
		const { chain, xpubs, snapshot } = this.#coin;
		const xpub = xpubs?.[kind];
		if (!xpub || !chain.receiveKinds.includes(kind)) throw new Error('wallet.receiveKind');
		const index = snapshot?.nextIndex[kind].receive ?? 0;
		return deriveOutput(chain, xpub, kind, 0, index).address;
	}

	async prepareSend(input: { destination: string; amount: bigint | 'max'; feeRate?: number }): Promise<Draft> {
		const coin = this.#coin;
		const chain = coin.chain;
		if (this.#sending || (await storage.get(storeKey('pendingBroadcast', chain.id))))
			throw new SendError('send.inProgress');
		const backend = coin.backend;
		// Not loaded or not yet synced is not "no money": report it as unreachable so the person just waits.
		if (!backend || !coin.xpubs || !coin.snapshot || !coin.synced) throw new BackendError('backend.offline');
		let feeRate = input.feeRate;
		if (feeRate === undefined) {
			const relay = await backend.relayFeeRate();
			if (!Number.isFinite(relay) || relay > chain.fee.max) throw new BackendError('backend.badData', 'fee rate');
			// What the server calls normal is only a default: a hostile one must not be able to make it expensive.
			feeRate = defaultFeeRate(chain, relay, await backend.estimateFeeRate());
		}
		// The server may have changed, or the wallet been replaced, while the rate was being asked.
		const { xpubs, snapshot } = coin;
		if (!xpubs || !snapshot || !coin.synced) throw new BackendError('backend.offline');
		const draft = buildDraft({
			chain,
			snapshot,
			xpubs,
			destination: input.destination,
			amount: input.amount,
			feeRate
		});
		await this.#checkedPrevTxs(coin, backend, draft);
		return draft;
	}

	async send(draft: Draft, password: string): Promise<string> {
		// Synchronous, so a second call in the same tick already sees it.
		if (this.#sending) throw new SendError('send.inProgress');
		const coin = this.#coin;
		// A payment prepared for one coin is never sent while another is selected.
		if (draft.chain !== coin.chain.id) throw new SendError('send.stale');
		this.#sending = true;
		try {
			// Copied now: the caller's (possibly reactive) draft may change while the lock and the KDF are awaited.
			const copy = cloneDraft(draft);
			const id = await this.#withSendLock(coin.chain.id, () => this.#signAndBroadcast(coin, copy, password));
			await this.#refresh(coin).catch(() => {});
			return id;
		} finally {
			this.#sending = false;
		}
	}

	async revealMnemonic(password: string): Promise<string> {
		if (!this.#vault) throw new Error('wallet.empty');
		return decryptMnemonic(this.#vault, password);
	}

	async wipe(password: string): Promise<void> {
		if (!this.#vault) throw new Error('wallet.empty');
		await decryptMnemonic(this.#vault, password); // proves the caller knows it
		await this.#exclusive(async () => {
			// Refreshes already running must not write after the clear. If the clear fails, the wallet carries on
			// and syncs again from scratch.
			for (const id of CHAIN_IDS) this.#coins[id].generation++;
			try {
				await storage.clear();
			} catch (e) {
				for (const id of CHAIN_IDS) {
					const coin = this.#coins[id];
					coin.synced = false;
					coin.cache = newDiscoverCache();
					if (coin.backend) void this.#refresh(coin).catch(() => {});
				}
				throw e;
			}
			for (const id of CHAIN_IDS) {
				const coin = this.#coins[id];
				coin.synced = false;
				coin.syncError = null;
				coin.disconnect();
				coin.forget(null);
			}
			this.#vault = null;
			this.#phase = 'empty';
			this.#active = DEFAULT_COIN;
			settings.coin = DEFAULT_COIN;
		});
	}

	/** Connects to the server now in settings, dropping the old connection. Call after the server address changes. */
	reconnect(id: ChainId = this.#active): void {
		const coin = this.#coins[id];
		// A coin that was never connected picks the new server up when it is first selected.
		if (this.#phase !== 'ready' || !coin.xpubs || (!coin.backend && id !== this.#active)) return;
		// A refresh still running on the old server is dropped, and sending waits for the new one.
		coin.resetSync();
		this.#startBackend(coin);
		void this.#refresh(coin).catch(() => {});
	}

	/** Finishes any unanswered broadcast, then re-syncs the selected coin. */
	refresh(): Promise<void> {
		return this.#refresh(this.#coin);
	}

	#connect(coin: Coin): void {
		if (!coin.xpubs) return;
		this.#startBackend(coin);
		void this.#refresh(coin).catch(() => {});
	}

	/** Calls made while a refresh is running join it and trigger a rerun. */
	#refresh(coin: Coin): Promise<void> {
		if (coin.refreshing) {
			coin.refreshAgain = true;
			return coin.refreshing;
		}
		const run = (async () => {
			let failure: unknown;
			let failed = false;
			do {
				coin.refreshAgain = false;
				const generation = coin.generation;
				try {
					await this.#refreshOnce(coin);
					failed = false;
				} catch (e) {
					// A refresh cut off by a reconnect or wipe is not this run's error: the rerun covers it.
					if (generation === coin.generation && !coin.refreshAgain) {
						coin.syncError = e;
						throw e;
					}
					failure = e;
					failed = true;
				}
				if (generation !== coin.generation) coin.refreshAgain = true;
			} while (coin.refreshAgain);
			if (failed) throw failure;
		})().finally(() => (coin.refreshing = null));
		coin.refreshing = run;
		return run;
	}

	#startBackend(coin: Coin): void {
		coin.backend?.close();
		const backend = this.#deps.createBackend(coin.chain, settings.serversFor(coin.chain));
		coin.backend = backend;
		coin.connection = 'connecting';
		backend.onStatus((s) => {
			if (coin.backend !== backend) return;
			coin.connection = s;
			// A failure from before the connection was up (or while it was down) is stale: a new sync follows.
			if (s === 'connected') coin.syncError = null;
		});
		backend.onNewBlock(() => {
			if (coin.backend === backend) void this.#refresh(coin).catch(() => {});
		});
		backend.onServerChange(() => {
			if (coin.backend === backend) coin.resetSync();
		});
		backend.connect().catch(() => {});
	}

	async #refreshOnce(coin: Coin): Promise<void> {
		const backend = coin.backend;
		const xpubs = coin.xpubs;
		const generation = coin.generation;
		if (!backend || !xpubs) return;
		await this.#resolvePending(coin, backend);
		const snap = await discover(coin.chain, backend, xpubs, coin.cache);
		if (generation !== coin.generation) return;
		this.#releaseSpent(coin, snap);
		coin.snapshot = this.#withoutSpent(coin, snap);
		coin.synced = true;
		coin.syncError = null;
		await this.#persistSnapshot(coin);
	}

	/** An earlier send may have died between signing and the server's answer: confirm it landed, or push it again. */
	async #resolvePending(coin: Coin, backend: ChainBackend): Promise<void> {
		if (this.#sending) return;
		const key = storeKey('pendingBroadcast', coin.chain.id);
		// Looked at before locking, so an ordinary refresh never holds the lock against a send or a wipe.
		if ((await storage.get(key)) === undefined) return;
		try {
			await this.#withSendLock(coin.chain.id, async () => {
				const rec = await storage.get<PendingBroadcast>(key);
				if (!rec) return;
				try {
					await backend.getTransaction(rec.txid);
				} catch (e) {
					// Only "the server does not have it" (badData) may lead to a rebroadcast; offline or timeout
					// says nothing, so those keep the record and surface to the caller.
					if (!(e instanceof BackendError) || e.code !== 'backend.badData') throw e;
					try {
						await backend.broadcast(hexToBytes(rec.raw));
					} catch (b) {
						// A rejection means the network will never take it (or already has it): either way the record is done.
						if (!(b instanceof BackendError) || b.code !== 'backend.rejected') throw b;
						for (const o of rec.outpoints) coin.spent.delete(o); // dead: its coins are spendable again
					}
				}
				await storage.delete(key);
			});
		} catch (e) {
			if (e instanceof SendError && e.code === 'send.inProgress') return; // a send holds the lock; it will finish the job
			throw e;
		}
	}

	async #signAndBroadcast(coin: Coin, draft: Draft, password: string): Promise<string> {
		const chain = coin.chain;
		const key = storeKey('pendingBroadcast', chain.id);
		const backend = coin.backend;
		const generation = coin.generation;
		if (!backend || !this.#vault || !coin.synced) throw new BackendError('backend.offline');
		if (await storage.get(key)) throw new SendError('send.inProgress');

		// Every coin must still be spendable as far as this wallet knows: a draft built before an earlier payment,
		// or sent twice, would otherwise re-sign spent coins (and, being replaceable, could displace that payment).
		const live = new Set((coin.snapshot?.utxos ?? []).map((u) => `${u.txid}:${u.vout}`));
		for (const u of draft.inputs) {
			const o = `${u.txid}:${u.vout}`;
			if (!live.has(o) || coin.spent.has(o)) throw new SendError('send.stale');
		}
		const prevTxs = await this.#checkedPrevTxs(coin, backend, draft);
		const xpubs = coin.xpubs!;
		const changeScript = nextChangeScript(chain, xpubs, coin.snapshot!);
		checkDraft(chain, draft, draft.inputs.map((u) => prevTxs.get(u.txid)!.outs[u.vout]), changeScript);

		const mnemonic = await decryptMnemonic(this.#vault, password);
		// Another tab may have spent these coins since this tab last synced. It cannot be sending this coin now (we
		// hold the lock), so asking the server about exactly these coins settles it before anything is signed.
		await this.#requireStillUnspent(coin, backend, draft);
		if (await storage.get(key)) throw new SendError('send.inProgress');
		// The server changed while we were asking: what was checked against the old one no longer counts.
		if (generation !== coin.generation) throw new BackendError('backend.offline');
		const seed = mnemonicToSeed(mnemonic);
		let raw: Uint8Array;
		try {
			// Every stored account key must belong to this seed: receive addresses are shown from them, and a wrong one
			// would display an address the mnemonic does not control.
			if (!sameXpubs(chain, accountXpubs(chain, seed), xpubs)) throw new SendError('send.signFailed');
			raw = signDraft(chain, draft, seed, prevTxs);
		} finally {
			seed.fill(0);
		}
		const id = txid(chain, parseTx(chain, raw));
		const record: PendingBroadcast = {
			txid: id,
			raw: bytesToHex(raw),
			outpoints: draft.inputs.map((u) => `${u.txid}:${u.vout}`)
		};
		await storage.set(key, record);
		let answered: string;
		try {
			answered = await backend.broadcast(raw);
		} catch (e) {
			// Rejected: the network refused it, nothing is in flight. Anything else: outcome unknown, keep the
			// record and treat the coins as spent until a refresh shows otherwise.
			if (e instanceof BackendError && e.code === 'backend.rejected') await storage.delete(key);
			else await this.#markSpent(coin, record.outpoints);
			throw e;
		}
		await this.#markSpent(coin, record.outpoints);
		if (answered.toLowerCase() !== id) throw new BackendError('backend.badData', 'broadcast txid'); // record kept
		await storage.delete(key);
		return id;
	}

	/** Throws send.stale unless the server still lists every input of the draft as unspent. */
	async #requireStillUnspent(coin: Coin, backend: ChainBackend, draft: Draft): Promise<void> {
		const byScript = new Map<string, Uint8Array>();
		for (const u of draft.inputs) byScript.set(bytesToHex(u.script), u.script);
		const unspent = new Set<string>();
		for (const script of byScript.values())
			for (const u of await backend.listUnspent(script)) unspent.add(`${u.txid.toLowerCase()}:${u.vout}`);
		if (draft.inputs.some((u) => !unspent.has(`${u.txid}:${u.vout}`))) {
			void this.#refresh(coin).catch(() => {}); // pick up whatever spent them
			throw new SendError('send.stale');
		}
	}

	async #markSpent(coin: Coin, outpoints: string[]): Promise<void> {
		for (const o of outpoints) coin.spent.add(o);
		if (coin.snapshot) coin.snapshot = this.#withoutSpent(coin, coin.snapshot);
		await this.#persistSnapshot(coin).catch(() => {}); // the broadcast result matters more than this write
	}

	/** Stores the filtered snapshot, so a reload never shows coins this wallet already spent. */
	async #persistSnapshot(coin: Coin): Promise<void> {
		if (!coin.snapshot) return;
		const generation = coin.generation;
		const key = storeKey('snapshot', coin.chain.id);
		await storage.set(key, snapshotToJson(coin.snapshot));
		// A wipe or replace that ran during the write must not be left with this snapshot behind.
		if (generation !== coin.generation) await storage.delete(key).catch(() => {});
	}

	/** Drops every outpoint a transaction in the snapshot's history now spends: the server has caught up. */
	#releaseSpent(coin: Coin, snap: Snapshot): void {
		if (coin.spent.size === 0) return;
		for (const h of snap.history) {
			const tx = coin.cache.txs.get(h.txid);
			for (const i of tx?.ins ?? []) coin.spent.delete(`${i.txid}:${i.vout}`);
		}
	}

	#withoutSpent(coin: Coin, snap: Snapshot): Snapshot {
		const spent = coin.spent;
		if (spent.size === 0) return snap;
		const utxos = snap.utxos.filter((u) => !spent.has(`${u.txid}:${u.vout}`));
		const confirmed = utxos.reduce((n, u) => (u.height > 0 ? n + u.value : n), 0n);
		const history = snap.history.map((h) => ({
			...h,
			outputs: h.outputs.map((o) => (spent.has(`${h.txid}:${o.vout}`) ? { ...o, held: false } : o))
		}));
		return { ...snap, utxos, history, confirmed };
	}

	/** Fetches the transaction behind every input and requires its output to match the draft's value and script. */
	async #checkedPrevTxs(coin: Coin, backend: ChainBackend, draft: Draft): Promise<Map<string, Tx>> {
		const ids = [...new Set(draft.inputs.map((u) => u.txid))];
		const prevTxs = new Map<string, Tx>();
		for (const id of ids) prevTxs.set(id, await fetchTx(coin.chain, backend, id, coin.cache));
		for (const u of draft.inputs) {
			const out = prevTxs.get(u.txid)!.outs[u.vout];
			if (!out || out.value !== u.value || !sameBytes(out.script, u.script))
				throw new BackendError('backend.badData', 'previous output mismatch');
		}
		return prevTxs;
	}

	/**
	 * Runs a change to the wallet as a whole; refused while a payment of any coin is being sent, in this tab or another.
	 * A leftover record of an earlier send does not block it: the coins belong to the mnemonic, not the record.
	 */
	async #exclusive<T>(fn: () => Promise<T>): Promise<T> {
		if (this.#sending) throw new SendError('send.inProgress');
		const lockFrom = async (i: number): Promise<T> => {
			if (i < CHAIN_IDS.length) return this.#withSendLock(CHAIN_IDS[i], () => lockFrom(i + 1));
			if (this.#sending) throw new SendError('send.inProgress');
			return fn();
		};
		return lockFrom(0);
	}

	/** Runs `fn` while holding a coin's cross-tab send lock; throws send.inProgress if another tab (or call) has it. */
	async #withSendLock<T>(id: ChainId, fn: () => Promise<T>): Promise<T> {
		// The GRS name is the one older versions use, so an old tab and a new one still exclude each other.
		const name = id === 'grs' ? SEND_LOCK : `${SEND_LOCK}:${id}`;
		const locks = globalThis.navigator?.locks;
		if (locks) {
			return locks.request(name, { ifAvailable: true }, async (lock) => {
				if (!lock) throw new SendError('send.inProgress');
				return fn();
			});
		}
		// No Web Locks (old browsers, tests): fall back to this tab only.
		if (this.#localLocks.has(name)) throw new SendError('send.inProgress');
		this.#localLocks.add(name);
		try {
			return await fn();
		} finally {
			this.#localLocks.delete(name);
		}
	}
}

function snapFrom(v: unknown): Snapshot | null {
	return v === undefined ? null : snapshotFromJson(v);
}

export function createWallet(deps: WalletDeps): Wallet {
	return new Wallet(deps);
}

/** The app-wide wallet. Creates no sockets or storage handles until `init()`. */
export const wallet = createWallet({ createBackend: (chain, servers) => createElectrumBackend(chain, servers) });
