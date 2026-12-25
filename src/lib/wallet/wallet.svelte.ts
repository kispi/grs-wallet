import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { createElectrumBackend } from '../backend/electrum.js';
import {
	BackendError,
	type ChainBackend,
	type ConnectionStatus
} from '../backend/types.js';
import { SendError } from '../grs/coinselect.js';
import { ACCOUNT_KINDS, accountXpub, deriveOutput, mnemonicToSeed, parseMnemonic, RECEIVE_KINDS, type AccountKind } from '../grs/keys.js';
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
import { buildDraft, checkDraft, cloneDraft, MAX_DEFAULT_FEE_RATE, MAX_FEE_RATE, signDraft, type Draft } from './send.js';

const SEND_LOCK = 'grs-wallet-send';

/** Written before broadcasting so an unanswered broadcast can be finished or confirmed on the next refresh. */
interface PendingBroadcast {
	txid: string;
	/** Signed transaction, hex. */
	raw: string;
	outpoints: string[];
}

type Xpubs = Record<AccountKind, string>;

export interface WalletDeps {
	createBackend(url: string): ChainBackend;
}

const isXpubs = (v: unknown): v is Xpubs =>
	typeof v === 'object' && v !== null && ACCOUNT_KINDS.every((k) => typeof (v as Xpubs)[k] === 'string');

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

class Wallet {
	#phase = $state<'loading' | 'empty' | 'ready'>('loading');
	#connection = $state<ConnectionStatus>('connecting');
	#snapshot = $state.raw<Snapshot | null>(null);
	#sending = $state(false);

	#deps: WalletDeps;
	#backend: ChainBackend | null = null;
	#xpubs: Xpubs | null = null;
	#vault: VaultRecord | null = null;
	#cache: DiscoverCache = newDiscoverCache();
	/** Bumped whenever the wallet is replaced or wiped, so a refresh from before cannot write into the new state. */
	#generation = 0;
	#refreshing: Promise<void> | null = null;
	#refreshAgain = false;
	#localLock = false;
	/** True once a discover has completed in this session; a snapshot loaded from storage is display-only. */
	#synced = $state(false);
	/** Why the latest refresh failed (null while none has, or after one worked). Lets the screens offer a retry. */
	#syncError = $state.raw<unknown>(null);
	/** Outpoints this session has spent (or may have): hidden from the snapshot until a refresh shows the spend. */
	#spent = new Set<string>();

	constructor(deps: WalletDeps) {
		this.#deps = deps;
	}

	get phase() {
		return this.#phase;
	}
	get connection() {
		return this.#connection;
	}
	get snapshot() {
		return this.#snapshot;
	}
	/** True once a sync has completed in this session (a snapshot restored from storage does not count). */
	get synced() {
		return this.#synced;
	}
	get syncError() {
		return this.#syncError;
	}
	/** Whether an earlier payment was left unresolved. Wiping or replacing the wallet makes this device forget it. */
	async hasPendingSend(): Promise<boolean> {
		return (await storage.get('pendingBroadcast')) !== undefined;
	}

	get sending() {
		return this.#sending;
	}

	async init(): Promise<void> {
		settings.load();
		const [vault, xpubs, snap] = await Promise.all([
			storage.get<VaultRecord>('vault'),
			storage.get<unknown>('xpubs'),
			storage.get<unknown>('snapshot')
		]);
		if (!vault) {
			this.#phase = 'empty';
			return;
		}
		if (!isXpubs(xpubs)) throw new Error('wallet.corrupt');
		this.#vault = vault;
		this.#xpubs = xpubs;
		this.#snapshot = snapFrom(snap);
		this.#phase = 'ready';
		this.#startBackend();
		void this.refresh().catch(() => {});
	}

	/** New wallet or restore alike. Replaces any existing vault. */
	async create(mnemonic: string, password: string): Promise<void> {
		const normalized = parseMnemonic(mnemonic);
		const seed = mnemonicToSeed(normalized);
		let xpubs: Xpubs;
		let vault: VaultRecord;
		try {
			xpubs = Object.fromEntries(ACCOUNT_KINDS.map((k) => [k, accountXpub(seed, k)])) as Xpubs;
			vault = await encryptMnemonic(normalized, password);
		} finally {
			seed.fill(0);
		}
		// A wallet that can still be read must not be replaced under a payment that is being sent or unresolved.
		// A corrupt one (no usable vault or xpubs) can always be replaced; that is how it gets repaired.
		const replace = async () => {
			this.#generation++;
			this.#synced = false;
			this.#syncError = null;
			this.#backend?.close();
			this.#backend = null;
			// Replace in an order where a crash can never leave new xpubs beside an old vault (or the reverse): the old
			// xpubs go first, so a half-finished replace reads as "xpubs missing" (init reports corruption) and never
			// as a wallet whose displayed addresses belong to a different seed.
			await storage.delete('snapshot');
			await storage.delete('pendingBroadcast');
			await storage.delete('xpubs');
			await storage.set('vault', vault);
			await storage.set('xpubs', xpubs);
			this.#vault = vault;
			this.#xpubs = xpubs;
			this.#snapshot = null;
			this.#spent.clear();
			this.#cache = newDiscoverCache();
			this.#phase = 'ready';
		};
		if (this.#vault && this.#xpubs) await this.#exclusive(replace);
		else await replace();
		this.#startBackend();
		void this.refresh().catch(() => {});
	}

	receiveAddress(kind: AccountKind): string {
		if (!this.#xpubs || !RECEIVE_KINDS.includes(kind)) throw new Error('wallet.receiveKind');
		const index = this.#snapshot?.nextIndex[kind].receive ?? 0;
		return deriveOutput(this.#xpubs[kind], kind, 0, index).address;
	}

	async prepareSend(input: { destination: string; amount: bigint | 'max'; feeRate?: number }): Promise<Draft> {
		if (this.#sending || (await storage.get('pendingBroadcast'))) throw new SendError('send.inProgress');
		const backend = this.#backend;
		// Not loaded or not yet synced is not "no money": report it as unreachable so the person just waits.
		if (!backend || !this.#xpubs || !this.#snapshot || !this.#synced) throw new BackendError('backend.offline');
		let feeRate = input.feeRate;
		if (feeRate === undefined) {
			feeRate = await backend.relayFeeRate();
			if (!Number.isFinite(feeRate) || feeRate > MAX_FEE_RATE) throw new BackendError('backend.badData', 'fee rate');
			// What the server calls normal is only a default: a hostile one must not be able to make it expensive.
			feeRate = Math.min(feeRate, MAX_DEFAULT_FEE_RATE);
		}
		const draft = buildDraft({
			snapshot: this.#snapshot,
			xpubs: this.#xpubs,
			destination: input.destination,
			amount: input.amount,
			feeRate
		});
		await this.#checkedPrevTxs(backend, draft);
		return draft;
	}

	async send(draft: Draft, password: string): Promise<string> {
		// Synchronous, so a second call in the same tick already sees it.
		if (this.#sending) throw new SendError('send.inProgress');
		this.#sending = true;
		try {
			// Copied now: the caller's (possibly reactive) draft may change while the lock and the KDF are awaited.
			const copy = cloneDraft(draft);
			const id = await this.#withSendLock(() => this.#signAndBroadcast(copy, password));
			await this.refresh().catch(() => {});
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
			this.#generation++;
			try {
				await storage.clear();
			} catch (e) {
				this.#synced = false;
				this.#cache = newDiscoverCache();
				void this.refresh().catch(() => {});
				throw e;
			}
			this.#synced = false;
			this.#syncError = null;
			this.#backend?.close();
			this.#backend = null;
			this.#vault = null;
			this.#xpubs = null;
			this.#snapshot = null;
			this.#spent.clear();
			this.#cache = newDiscoverCache();
			this.#phase = 'empty';
		});
	}

	/** Connects to the server now in settings, dropping the old connection. Call after the server address changes. */
	reconnect(): void {
		if (this.#phase !== 'ready') return;
		// Nothing the old server said may count: a refresh still running on it is dropped, and sending waits for the new one.
		this.#generation++;
		this.#synced = false;
		this.#syncError = null;
		this.#cache = newDiscoverCache();
		this.#startBackend();
		void this.refresh().catch(() => {});
	}

	/** Finishes any unanswered broadcast, then re-syncs. Calls made while one is running join it and trigger a rerun. */
	refresh(): Promise<void> {
		if (this.#refreshing) {
			this.#refreshAgain = true;
			return this.#refreshing;
		}
		const run = (async () => {
			let failure: unknown;
			let failed = false;
			do {
				this.#refreshAgain = false;
				const generation = this.#generation;
				try {
					await this.#refreshOnce();
					failed = false;
				} catch (e) {
					// A refresh cut off by a reconnect or wipe is not this run's error: the rerun covers it.
					if (generation === this.#generation && !this.#refreshAgain) {
						this.#syncError = e;
						throw e;
					}
					failure = e;
					failed = true;
				}
				if (generation !== this.#generation) this.#refreshAgain = true;
			} while (this.#refreshAgain);
			if (failed) throw failure;
		})().finally(() => (this.#refreshing = null));
		this.#refreshing = run;
		return run;
	}

	#startBackend(): void {
		this.#backend?.close();
		const backend = this.#deps.createBackend(settings.serverUrl);
		this.#backend = backend;
		this.#connection = 'connecting';
		backend.onStatus((s) => {
			if (this.#backend !== backend) return;
			this.#connection = s;
			// A failure from before the connection was up (or while it was down) is stale: a new sync follows.
			if (s === 'connected') this.#syncError = null;
		});
		backend.onNewBlock(() => {
			if (this.#backend === backend) void this.refresh().catch(() => {});
		});
		backend.connect().catch(() => {});
	}

	async #refreshOnce(): Promise<void> {
		const backend = this.#backend;
		const xpubs = this.#xpubs;
		const generation = this.#generation;
		if (!backend || !xpubs) return;
		await this.#resolvePending(backend);
		const snap = await discover(backend, xpubs, this.#cache);
		if (generation !== this.#generation) return;
		this.#releaseSpent(snap);
		this.#snapshot = this.#withoutSpent(snap);
		this.#synced = true;
		this.#syncError = null;
		await this.#persistSnapshot();
	}

	/** An earlier send may have died between signing and the server's answer: confirm it landed, or push it again. */
	async #resolvePending(backend: ChainBackend): Promise<void> {
		if (this.#sending) return;
		try {
			await this.#withSendLock(async () => {
				const rec = await storage.get<PendingBroadcast>('pendingBroadcast');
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
						for (const o of rec.outpoints) this.#spent.delete(o); // dead: its coins are spendable again
					}
				}
				await storage.delete('pendingBroadcast');
			});
		} catch (e) {
			if (e instanceof SendError && e.code === 'send.inProgress') return; // a send holds the lock; it will finish the job
			throw e;
		}
	}

	async #signAndBroadcast(draft: Draft, password: string): Promise<string> {
		const backend = this.#backend;
		if (!backend || !this.#vault || !this.#synced) throw new BackendError('backend.offline');
		if (await storage.get('pendingBroadcast')) throw new SendError('send.inProgress');

		// Every coin must still be spendable as far as this wallet knows: a draft built before an earlier payment,
		// or sent twice, would otherwise re-sign spent coins (and, being replaceable, could displace that payment).
		const live = new Set((this.#snapshot?.utxos ?? []).map((u) => `${u.txid}:${u.vout}`));
		for (const u of draft.inputs) {
			const o = `${u.txid}:${u.vout}`;
			if (!live.has(o) || this.#spent.has(o)) throw new SendError('send.stale');
		}
		const prevTxs = await this.#checkedPrevTxs(backend, draft);
		const xpubs = this.#xpubs!;
		const changeScript = deriveOutput(xpubs.p2wpkh, 'p2wpkh', 1, this.#snapshot!.nextIndex.p2wpkh.change).script;
		checkDraft(draft, draft.inputs.map((u) => prevTxs.get(u.txid)!.outs[u.vout]), changeScript);

		const mnemonic = await decryptMnemonic(this.#vault, password);
		// Another tab may have spent these coins since this tab last synced. It cannot be sending now (we hold the
		// lock), so asking the server about exactly these coins settles it before anything is signed.
		await this.#requireStillUnspent(backend, draft);
		if (await storage.get('pendingBroadcast')) throw new SendError('send.inProgress');
		const seed = mnemonicToSeed(mnemonic);
		let raw: Uint8Array;
		try {
			// Every stored account key must belong to this seed: receive addresses are shown from them, and a wrong one
			// would display an address the mnemonic does not control.
			if (ACCOUNT_KINDS.some((k) => accountXpub(seed, k) !== xpubs[k])) throw new SendError('send.signFailed');
			raw = signDraft(draft, seed, prevTxs);
		} finally {
			seed.fill(0);
		}
		const id = txid(parseTx(raw));
		const record: PendingBroadcast = {
			txid: id,
			raw: bytesToHex(raw),
			outpoints: draft.inputs.map((u) => `${u.txid}:${u.vout}`)
		};
		await storage.set('pendingBroadcast', record);
		let answered: string;
		try {
			answered = await backend.broadcast(raw);
		} catch (e) {
			// Rejected: the network refused it, nothing is in flight. Anything else: outcome unknown, keep the
			// record and treat the coins as spent until a refresh shows otherwise.
			if (e instanceof BackendError && e.code === 'backend.rejected') await storage.delete('pendingBroadcast');
			else await this.#markSpent(record.outpoints);
			throw e;
		}
		await this.#markSpent(record.outpoints);
		if (answered.toLowerCase() !== id) throw new BackendError('backend.badData', 'broadcast txid'); // record kept
		await storage.delete('pendingBroadcast');
		return id;
	}

	/** Throws send.stale unless the server still lists every input of the draft as unspent. */
	async #requireStillUnspent(backend: ChainBackend, draft: Draft): Promise<void> {
		const byScript = new Map<string, Uint8Array>();
		for (const u of draft.inputs) byScript.set(bytesToHex(u.script), u.script);
		const unspent = new Set<string>();
		for (const script of byScript.values())
			for (const u of await backend.listUnspent(script)) unspent.add(`${u.txid.toLowerCase()}:${u.vout}`);
		if (draft.inputs.some((u) => !unspent.has(`${u.txid}:${u.vout}`))) {
			void this.refresh().catch(() => {}); // pick up whatever spent them
			throw new SendError('send.stale');
		}
	}

	async #markSpent(outpoints: string[]): Promise<void> {
		for (const o of outpoints) this.#spent.add(o);
		if (this.#snapshot) this.#snapshot = this.#withoutSpent(this.#snapshot);
		await this.#persistSnapshot().catch(() => {}); // the broadcast result matters more than this write
	}

	/** Stores the filtered snapshot, so a reload never shows coins this wallet already spent. */
	async #persistSnapshot(): Promise<void> {
		if (!this.#snapshot) return;
		const generation = this.#generation;
		await storage.set('snapshot', snapshotToJson(this.#snapshot));
		// A wipe or replace that ran during the write must not be left with this snapshot behind.
		if (generation !== this.#generation) await storage.delete('snapshot').catch(() => {});
	}

	/** Drops every outpoint a transaction in the snapshot's history now spends: the server has caught up. */
	#releaseSpent(snap: Snapshot): void {
		if (this.#spent.size === 0) return;
		for (const h of snap.history) {
			const tx = this.#cache.txs.get(h.txid);
			for (const i of tx?.ins ?? []) this.#spent.delete(`${i.txid}:${i.vout}`);
		}
	}

	#withoutSpent(snap: Snapshot): Snapshot {
		if (this.#spent.size === 0) return snap;
		const utxos = snap.utxos.filter((u) => !this.#spent.has(`${u.txid}:${u.vout}`));
		const confirmed = utxos.reduce((n, u) => (u.height > 0 ? n + u.value : n), 0n);
		const history = snap.history.map((h) => ({
			...h,
			outputs: h.outputs.map((o) => (this.#spent.has(`${h.txid}:${o.vout}`) ? { ...o, held: false } : o))
		}));
		return { ...snap, utxos, history, confirmed };
	}

	/** Fetches the transaction behind every input and requires its output to match the draft's value and script. */
	async #checkedPrevTxs(backend: ChainBackend, draft: Draft): Promise<Map<string, Tx>> {
		const ids = [...new Set(draft.inputs.map((u) => u.txid))];
		const prevTxs = new Map<string, Tx>();
		for (const id of ids) prevTxs.set(id, await fetchTx(backend, id, this.#cache));
		for (const u of draft.inputs) {
			const out = prevTxs.get(u.txid)!.outs[u.vout];
			if (!out || out.value !== u.value || !sameBytes(out.script, u.script))
				throw new BackendError('backend.badData', 'previous output mismatch');
		}
		return prevTxs;
	}

	/**
	 * Runs a change that replaces the whole wallet; refused while a payment is actively being sent.
	 * A leftover record of an earlier send does not block it: the coins belong to the mnemonic, not the record.
	 */
	async #exclusive<T>(fn: () => Promise<T>): Promise<T> {
		if (this.#sending) throw new SendError('send.inProgress');
		return this.#withSendLock(async () => {
			if (this.#sending) throw new SendError('send.inProgress');
			return fn();
		});
	}

	/** Runs `fn` while holding the cross-tab send lock; throws send.inProgress if another tab (or call) has it. */
	async #withSendLock<T>(fn: () => Promise<T>): Promise<T> {
		const locks = globalThis.navigator?.locks;
		if (locks) {
			return locks.request(SEND_LOCK, { ifAvailable: true }, async (lock) => {
				if (!lock) throw new SendError('send.inProgress');
				return fn();
			});
		}
		// No Web Locks (old browsers, tests): fall back to this tab only.
		if (this.#localLock) throw new SendError('send.inProgress');
		this.#localLock = true;
		try {
			return await fn();
		} finally {
			this.#localLock = false;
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
export const wallet = createWallet({ createBackend: (url) => createElectrumBackend(url) });
