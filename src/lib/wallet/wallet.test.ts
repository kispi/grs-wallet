import { CHAINS } from '../chains.js';
import 'fake-indexeddb/auto';
import BIP32Factory from 'bip32';
import { initEccLib, networks, payments } from 'groestlcoinjs-lib';
import * as ecc from 'tiny-secp256k1';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendError, DEFAULT_SERVER } from '../backend/types.js';
import { settings } from '../settings.svelte.js';
import { decodeAddress as decodeAddressOn, encodeAddress as encodeAddressOn } from '../grs/address.js';
import { deriveOutput as deriveOutputOn, mnemonicToSeed } from '../grs/keys.js';
import { parseTx as parseTxOn, txid as txidOn } from '../grs/tx.js';
import { storage, StorageError } from '../storage.js';
import { FakeChain, ownScript, TEST_MNEMONIC, TEST_XPUBS } from './fake-chain.test-util.js';
import { snapshotFromJson } from './discover.js';
import { createWallet } from './wallet.svelte.js';

const GRS = CHAINS.grs;
const encodeAddress = (script: Uint8Array) => encodeAddressOn(GRS, script);
const decodeAddress = (input: string) => decodeAddressOn(GRS, input);
const deriveOutput = (xpub: string | undefined, kind: Parameters<typeof deriveOutputOn>[2], branch: 0 | 1, index: number) =>
	deriveOutputOn(GRS, xpub!, kind, branch, index);
const parseTx = (raw: Uint8Array) => parseTxOn(GRS, raw);
const txid = (tx: ReturnType<typeof parseTx>) => txidOn(GRS, tx);

// The real scrypt takes about a second per call; wallet.secrets.test.ts covers it once.
vi.mock('../vault.js', async (orig) => {
	const actual = await orig<typeof import('../vault.js')>();
	return {
		...actual,
		encryptMnemonic: async (m: string, p: string) => ({
			version: 1 as const,
			kdf: actual.DEFAULT_KDF,
			salt: '',
			nonce: '',
			ciphertext: btoa(JSON.stringify([p, m]))
		}),
		decryptMnemonic: async (r: { ciphertext: string }, p: string) => {
			const [pw, m] = JSON.parse(atob(r.ciphertext));
			if (pw !== p) throw new actual.VaultError('vault.wrongPassword');
			return m as string;
		}
	};
});

initEccLib(ecc);
const bip32 = BIP32Factory(ecc);
const PASSWORD = 'correct horse battery';
const dest = encodeAddress(new Uint8Array([0, 20, ...new Uint8Array(20).fill(9)]));

let chain: FakeChain;
const newWallet = () => createWallet({ createBackend: () => chain });

async function readyWallet() {
	const w = newWallet();
	await w.init();
	await w.create(TEST_MNEMONIC, PASSWORD);
	await w.refresh();
	return w;
}

beforeEach(() => {
	settings.coin = 'grs';
	chain = new FakeChain();
	chain.fund(ownScript('p2wpkh', 0, 0), 100_000n, 100);
});
afterEach(async () => {
	settings.coin = 'grs';
	vi.unstubAllGlobals();
	await storage.clear();
});

describe('wallet lifecycle', () => {
	it('is empty without a vault', async () => {
		const w = newWallet();
		expect(w.phase).toBe('loading');
		await w.init();
		expect(w.phase).toBe('empty');
	});

	it('creates, syncs, and hands out the next unused receive address', async () => {
		const w = await readyWallet();
		expect(w.phase).toBe('ready');
		expect(w.snapshot?.confirmed).toBe(100_000n);
		expect(w.connection).toBe('connected');
		expect(w.receiveAddress('p2wpkh')).toBe(deriveOutput(TEST_XPUBS.p2wpkh, 'p2wpkh', 0, 1).address);
		expect(w.receiveAddress('p2sh-p2wpkh')).toBe(deriveOutput(TEST_XPUBS['p2sh-p2wpkh'], 'p2sh-p2wpkh', 0, 0).address);
		expect(() => w.receiveAddress('p2pkh')).toThrow();
		expect(() => w.receiveAddress('p2tr')).toThrow(); // TAPROOT_RECEIVE is off
	});

	it('hands out receive addresses that an independent implementation derives from the same mnemonic', async () => {
		const w = await readyWallet();
		const root = bip32.fromSeed(Buffer.from(mnemonicToSeed(TEST_MNEMONIC)));
		const net = networks.bitcoin; // groestlcoinjs-lib mainnet
		const key = (purpose: number, index: number) =>
			Buffer.from(root.derivePath(`m/${purpose}'/17'/0'/0/${index}`).publicKey);
		// readyWallet funds p2wpkh index 0, so the next unused one is 1
		expect(w.receiveAddress('p2wpkh')).toBe(payments.p2wpkh({ pubkey: key(84, 1), network: net }).address);
		expect(w.receiveAddress('p2sh-p2wpkh')).toBe(
			payments.p2sh({ redeem: payments.p2wpkh({ pubkey: key(49, 0), network: net }), network: net }).address
		);
		// Taproot is off for receiving: the oracle address exists but the wallet refuses to hand it out.
		expect(payments.p2tr({ internalPubkey: key(86, 0).subarray(1), network: net }).address).toMatch(/^grs1p/);
		expect(() => w.receiveAddress('p2tr')).toThrow();
	});

	it('reports synced only after a sync of this session, not for a stored snapshot', async () => {
		const w = await readyWallet();
		expect(w.synced).toBe(true);
		chain.online = false;
		const w2 = newWallet();
		await w2.init();
		expect(w2.snapshot).not.toBeNull();
		expect(w2.synced).toBe(false);
	});

	it('shows index 0 before any snapshot exists', async () => {
		const w = newWallet();
		await w.init();
		await w.create(TEST_MNEMONIC, PASSWORD); // returns while the first sync is still running
		expect(w.snapshot).toBeNull();
		expect(w.receiveAddress('p2wpkh')).toBe(deriveOutput(TEST_XPUBS.p2wpkh, 'p2wpkh', 0, 0).address);
	});

	it('restores the stored snapshot on init without any network', async () => {
		await readyWallet();
		chain.online = false;
		const w2 = newWallet();
		await w2.init();
		expect(w2.phase).toBe('ready');
		expect(w2.snapshot?.confirmed).toBe(100_000n);
	});

	it('reveals the mnemonic only for the right password', async () => {
		const w = await readyWallet();
		await expect(w.revealMnemonic('wrong password!')).rejects.toMatchObject({ code: 'vault.wrongPassword' });
		expect(await w.revealMnemonic(PASSWORD)).toBe(TEST_MNEMONIC);
	});

	it('wipes everything only with the right password', async () => {
		const w = await readyWallet();
		await expect(w.wipe('wrong password!')).rejects.toMatchObject({ code: 'vault.wrongPassword' });
		expect(w.phase).toBe('ready');
		await w.wipe(PASSWORD);
		expect(w.phase).toBe('empty');
		expect(w.snapshot).toBeNull();
		expect(await storage.get('vault')).toBeUndefined();
		const w2 = newWallet();
		await w2.init();
		expect(w2.phase).toBe('empty');
	});

	it('a rejected mnemonic leaves the existing wallet alone', async () => {
		const w = await readyWallet();
		await expect(w.create(TEST_MNEMONIC.replace('about', 'abandon'), PASSWORD)).rejects.toMatchObject({
			code: 'mnemonic.checksum'
		});
		expect(w.phase).toBe('ready');
		expect(w.snapshot?.confirmed).toBe(100_000n);
		expect(await w.revealMnemonic(PASSWORD)).toBe(TEST_MNEMONIC);
	});

	it('create replaces an existing vault and discards its snapshot', async () => {
		const w = await readyWallet();
		const other = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
		await w.create(other, PASSWORD);
		expect(await w.revealMnemonic(PASSWORD)).toBe(other);
		expect(w.snapshot).toBeNull();
	});
});

describe('sync errors', () => {
	it('surfaces a failed first sync while connected, and clears it when a retry works', async () => {
		const w = newWallet();
		await w.init();
		const real = chain.getHistory.bind(chain);
		chain.getHistory = async () => {
			throw new BackendError('backend.badData', 'broken');
		};
		await w.create(TEST_MNEMONIC, PASSWORD);
		await expect(w.refresh()).rejects.toMatchObject({ code: 'backend.badData' });
		expect(w.connection).toBe('connected');
		expect(w.synced).toBe(false);
		expect(w.syncError).toMatchObject({ code: 'backend.badData' });

		chain.getHistory = real;
		await w.refresh();
		expect(w.synced).toBe(true);
		expect(w.syncError).toBeNull();
	});

	it('forgets an earlier failure when the connection comes up, since a new sync follows', async () => {
		const w = await readyWallet();
		chain.online = false;
		await expect(w.refresh()).rejects.toBeTruthy();
		expect(w.syncError).not.toBeNull();
		chain.online = true;
		await chain.connect(); // reports 'connected'
		expect(w.syncError).toBeNull();
	});

	it('starts with no error and forgets one when the server changes', async () => {
		const w = await readyWallet();
		expect(w.syncError).toBeNull();
		chain.online = false;
		await expect(w.refresh()).rejects.toBeTruthy();
		expect(w.syncError).not.toBeNull();
		chain.online = true;
		w.reconnect();
		expect(w.syncError).toBeNull();
		await w.refresh();
	});
});

describe('reconnect', () => {
	afterEach(() => {
		settings.serverUrl = DEFAULT_SERVER;
	});

	it('opens a new connection to the server now in settings, and closes the old one', async () => {
		const urls: string[] = [];
		const closes: string[] = [];
		const w = createWallet({
			createBackend: (_chain, servers) => {
				const url = servers[0];
				urls.push(url);
				const c = new FakeChain();
				c.fund(ownScript('p2wpkh', 0, 0), 100_000n, 100);
				c.close = () => void closes.push(url);
				return c;
			}
		});
		await w.init();
		await w.create(TEST_MNEMONIC, PASSWORD);
		const before = urls.length;
		settings.serverUrl = 'wss://other.example.test:50004';
		w.reconnect();
		expect(urls.slice(before)).toEqual(['wss://other.example.test:50004']);
		expect(closes).toContain(urls[before - 1]);
		await w.refresh();
		expect(w.connection).toBe('connected');
	});

	it('ignores a refresh that was in flight on the old server and waits for the new one before sending', async () => {
		class Gated extends FakeChain {
			gate: Promise<void> | null = null;
			async getHistory(script: Uint8Array) {
				if (this.gate) await this.gate;
				return super.getHistory(script);
			}
		}
		const open = (g: Gated) => {
			let release!: () => void;
			g.gate = new Promise<void>((r) => (release = r));
			return release;
		};
		const oldChain = new Gated();
		oldChain.fund(ownScript('p2wpkh', 0, 0), 100_000n, 100);
		const newChain = new Gated();
		newChain.fund(ownScript('p2wpkh', 0, 0), 50_000n, 100);
		const backends = [oldChain, newChain];
		const w = createWallet({ createBackend: () => backends.shift()! });
		await w.init();
		const releaseOld = open(oldChain);
		await w.create(TEST_MNEMONIC, PASSWORD); // its first refresh is now stuck on the old server
		const releaseNew = open(newChain);
		w.reconnect();
		releaseOld();
		await new Promise((r) => setTimeout(r, 30));
		expect(w.snapshot).toBeNull(); // nothing from the old server was written
		await expect(w.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).rejects.toMatchObject({
			code: 'backend.offline'
		});
		releaseNew();
		await w.refresh();
		expect(w.snapshot?.confirmed).toBe(50_000n);
		await expect(w.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).resolves.toBeTruthy();
	});

	it('syncs the new server even when the old discover is cut off and rejects', async () => {
		class Cut extends FakeChain {
			fails: ((e: Error) => void)[] = [];
			stuck = false;
			async getHistory(script: Uint8Array): Promise<{ txid: string; height: number }[]> {
				if (this.stuck) await new Promise<void>((_, rej) => this.fails.push(rej));
				return super.getHistory(script);
			}
			close() {
				for (const f of this.fails.splice(0)) f(new BackendError('backend.offline'));
			}
		}
		const oldChain = new Cut();
		oldChain.stuck = true;
		const newChain = new FakeChain();
		newChain.fund(ownScript('p2wpkh', 0, 0), 50_000n, 100);
		const backends: FakeChain[] = [oldChain, newChain];
		const w = createWallet({ createBackend: () => backends.shift()! });
		await w.init();
		await w.create(TEST_MNEMONIC, PASSWORD); // refresh now stuck on the old server
		await new Promise((r) => setTimeout(r, 20));
		w.reconnect(); // closes the old backend, which rejects its discover
		await w.refresh(); // joins the running loop, which must rerun against the new server
		expect(w.snapshot?.confirmed).toBe(50_000n);
		await expect(w.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).resolves.toBeTruthy();
	});

	it('does nothing before a wallet exists', async () => {
		const create = vi.fn(() => chain);
		const w = createWallet({ createBackend: create });
		await w.init();
		w.reconnect();
		expect(create).not.toHaveBeenCalled();
	});
});

describe('wipe and replace', () => {
	const pending = { txid: 'ab'.repeat(32), raw: '00', outpoints: [] };

	it('refuses to wipe or replace while a send is running, and changes nothing', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		chain.broadcastImpl = async (raw) => {
			await held;
			const tx = parseTx(raw);
			chain.txs.set(txid(tx), { raw, tx, height: 0 });
			return txid(tx);
		};
		const sending = w.send(draft, PASSWORD);
		await new Promise((r) => setTimeout(r, 30));
		await expect(w.wipe(PASSWORD)).rejects.toMatchObject({ code: 'send.inProgress' });
		await expect(w.create(TEST_MNEMONIC, PASSWORD)).rejects.toMatchObject({ code: 'send.inProgress' });
		expect(w.phase).toBe('ready');
		release();
		await sending;
		expect(await storage.get('vault')).toBeDefined();
	});

	it('a leftover pending record does not block wipe or replace; it is reported and then cleared', async () => {
		const w = await readyWallet();
		expect(await w.hasPendingSend()).toBe(false);
		await storage.set('pendingBroadcast', pending);
		expect(await w.hasPendingSend()).toBe(true);
		await w.create(TEST_MNEMONIC, PASSWORD);
		expect(await storage.get('pendingBroadcast')).toBeUndefined();
		await storage.set('pendingBroadcast', pending);
		await w.wipe(PASSWORD);
		expect(w.phase).toBe('empty');
		expect(await storage.get('pendingBroadcast')).toBeUndefined();
		expect(await w.hasPendingSend()).toBe(false);
	});

	it('replaces a corrupt wallet even with a leftover pending record, clearing it', async () => {
		await storage.set('vault', { version: 1 });
		await storage.set('pendingBroadcast', pending);
		const w = newWallet();
		await expect(w.init()).rejects.toThrow('wallet.corrupt');
		await w.create(TEST_MNEMONIC, PASSWORD);
		expect(w.phase).toBe('ready');
		expect(await storage.get('pendingBroadcast')).toBeUndefined();
	});

	it('a snapshot write that lands after a wipe is removed again', async () => {
		const w = await readyWallet();
		const set = storage.set.bind(storage);
		let hold!: () => void;
		let reached!: () => void;
		const gate = new Promise<void>((r) => (hold = r));
		const atWrite = new Promise<void>((r) => (reached = r));
		vi.spyOn(storage, 'set').mockImplementation(async (k, v) => {
			if (k === 'snapshot') {
				reached();
				await gate;
			}
			return set(k, v);
		});
		const refreshing = w.refresh(); // will persist its snapshot, held at the write
		await atWrite;
		await w.wipe(PASSWORD);
		hold();
		await refreshing.catch(() => {});
		await new Promise((r) => setTimeout(r, 20));
		expect(await storage.get('snapshot')).toBeUndefined();
	});

	it('leaves the wallet fully working when wiping fails in storage', async () => {
		const w = await readyWallet();
		const close = vi.spyOn(chain, 'close');
		vi.spyOn(storage, 'clear').mockRejectedValueOnce(new StorageError('storage.unavailable'));
		await expect(w.wipe(PASSWORD)).rejects.toMatchObject({ code: 'storage.unavailable' });
		expect(w.phase).toBe('ready');
		expect(w.snapshot?.confirmed).toBe(100_000n);
		expect(close).not.toHaveBeenCalled();
		await w.refresh(); // a refresh started by the failed wipe must still be able to sync
		expect(w.connection).toBe('connected');
		await expect(w.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).resolves.toBeTruthy();
		expect(await w.revealMnemonic(PASSWORD)).toBe(TEST_MNEMONIC);
	});
});

describe('prepareSend', () => {
	it('is backend.offline, not send.insufficient, before the wallet is loaded or first synced', async () => {
		const early = newWallet();
		await expect(early.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).rejects.toMatchObject({
			code: 'backend.offline'
		});
		chain.online = false;
		const unsynced = newWallet();
		await unsynced.init();
		await unsynced.create(TEST_MNEMONIC, PASSWORD);
		await expect(unsynced.refresh()).rejects.toMatchObject({ code: 'backend.offline' });
		await expect(unsynced.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).rejects.toMatchObject({
			code: 'backend.offline'
		});
	});

	it('defaults the fee rate to the relay fee', async () => {
		const w = await readyWallet();
		chain.feeRate = 3;
		const a = await w.prepareSend({ destination: dest, amount: 10_000n });
		const b = await w.prepareSend({ destination: dest, amount: 10_000n, feeRate: 3 });
		expect(a.fee).toBe(b.fee);
	});

	it('treats a relay fee above 1000 (or not a number) as bad data and refuses an explicit one above 1000', async () => {
		const w = await readyWallet();
		chain.feeRate = 1001;
		await expect(w.prepareSend({ destination: dest, amount: 10_000n })).rejects.toMatchObject({ code: 'backend.badData' });
		await expect(w.prepareSend({ destination: dest, amount: 10_000n, feeRate: 1001 })).rejects.toMatchObject({
			code: 'send.feeRate'
		});
	});

	it('caps a server-chosen default fee rate at 20 sat/vB but leaves the person own rate alone', async () => {
		const w = await readyWallet();
		chain.feeRate = 500;
		const dflt = await w.prepareSend({ destination: dest, amount: 10_000n });
		const at20 = await w.prepareSend({ destination: dest, amount: 10_000n, feeRate: 20 });
		const at500 = await w.prepareSend({ destination: dest, amount: 10_000n, feeRate: 500 });
		expect(dflt.fee).toBe(at20.fee);
		expect(at500.fee).toBeGreaterThan(at20.fee * 20n);
	});

	it('shows the real value when the server inflates a UTXO, and the draft passes verification', async () => {
		const w = newWallet();
		await w.init();
		chain.inflateBy = 1_000_000n;
		await w.create(TEST_MNEMONIC, PASSWORD);
		await w.refresh();
		expect(w.snapshot?.confirmed).toBe(100_000n);
		await expect(w.prepareSend({ destination: dest, amount: 50_000n, feeRate: 1 })).resolves.toBeTruthy();
	});
});

describe('send', () => {
	it('signs, broadcasts once, clears the record and refreshes', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		const id = await w.send(draft, PASSWORD);
		expect(chain.broadcasts).toHaveLength(1);
		const tx = parseTx(chain.broadcasts[0]);
		expect(txid(tx)).toBe(id);
		expect(tx.outs[0]).toEqual({ value: 40_000n, script: decodeAddress(dest).script });
		expect(await storage.get('pendingBroadcast')).toBeUndefined();
		expect(w.sending).toBe(false);
		expect(w.snapshot?.history[0].txid).toBe(id);
		expect(w.snapshot?.history[0].delta).toBe(-(40_000n + draft.fee));
	});

	it('send on a wallet that is not loaded is backend.offline', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		const unloaded = newWallet();
		unloaded.selectChain('grs');
		await expect(unloaded.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
	});

	it('a wrong password never reaches the network', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		await expect(w.send(draft, 'wrong password!')).rejects.toMatchObject({ code: 'vault.wrongPassword' });
		expect(chain.broadcasts).toHaveLength(0);
		expect(await storage.get('pendingBroadcast')).toBeUndefined();
		expect(w.sending).toBe(false);
	});

	it('two overlapping sends broadcast once and the second is send.inProgress', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		const first = w.send(draft, PASSWORD);
		expect(w.sending).toBe(true);
		const second = w.send(draft, PASSWORD);
		await expect(second).rejects.toMatchObject({ code: 'send.inProgress' });
		await first;
		expect(chain.broadcasts).toHaveLength(1);
	});

	it('is send.inProgress when another tab holds the lock', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		vi.stubGlobal('navigator', {
			locks: { request: async (_n: string, _o: unknown, cb: (l: unknown) => unknown) => cb(null) }
		});
		await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'send.inProgress' });
		expect(chain.broadcasts).toHaveLength(0);
		expect(w.sending).toBe(false);
	});

	describe('lost connection during broadcast', () => {
		async function offlineSend() {
			const w = await readyWallet();
			const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			chain.broadcastImpl = async () => {
				throw new BackendError('backend.offline');
			};
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
			chain.broadcastImpl = null;
			const rec = (await storage.get('pendingBroadcast')) as { txid: string; raw: string; outpoints: string[] };
			expect(rec.txid).toHaveLength(64);
			expect(rec.outpoints).toEqual(draft.inputs.map((u) => `${u.txid}:${u.vout}`));
			return { w, draft, rec };
		}

		it('keeps the record and blocks new sends', async () => {
			const { w } = await offlineSend();
			await expect(w.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).rejects.toMatchObject({
				code: 'send.inProgress'
			});
		});

		it('clears the record on the next refresh if the server knows the transaction', async () => {
			const { w, rec } = await offlineSend();
			const raw = chain.broadcasts[0];
			chain.txs.set(rec.txid, { raw, tx: parseTx(raw), height: 0 });
			await w.refresh();
			expect(await storage.get('pendingBroadcast')).toBeUndefined();
			expect(chain.broadcasts).toHaveLength(1); // not sent again
			await expect(w.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 })).resolves.toBeTruthy();
		});

		it('rebroadcasts the same raw if the server does not know it', async () => {
			const { w } = await offlineSend();
			await w.refresh();
			expect(chain.broadcasts).toHaveLength(2);
			expect(chain.broadcasts[1]).toEqual(chain.broadcasts[0]);
			expect(await storage.get('pendingBroadcast')).toBeUndefined();
		});

		it('keeps the record while still offline', async () => {
			const { w } = await offlineSend();
			chain.online = false;
			await expect(w.refresh()).rejects.toMatchObject({ code: 'backend.offline' });
			expect(await storage.get('pendingBroadcast')).toBeDefined();
		});
	});

	it('drops the record when the network rejects the transaction', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		chain.broadcastImpl = async () => {
			throw new BackendError('backend.rejected', 'bad-txns');
		};
		await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.rejected' });
		expect(await storage.get('pendingBroadcast')).toBeUndefined();
		expect(w.sending).toBe(false);
	});

	describe('stale and duplicate drafts', () => {
		it('rejects re-sending the same draft with send.stale and broadcasts once', async () => {
			const w = await readyWallet();
			const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			await w.send(draft, PASSWORD);
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'send.stale' });
			expect(chain.broadcasts).toHaveLength(1);
		});

		it('rejects a second draft built over the same coins', async () => {
			const w = await readyWallet();
			const d1 = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			const d2 = await w.prepareSend({ destination: dest, amount: 30_000n, feeRate: 50 });
			await w.send(d1, PASSWORD);
			await expect(w.send(d2, PASSWORD)).rejects.toMatchObject({ code: 'send.stale' });
			expect(chain.broadcasts).toHaveLength(1);
		});

		it('does not signal replaceability, so a conflicting transaction cannot displace an earlier payment', async () => {
			const w = await readyWallet();
			const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			await w.send(draft, PASSWORD);
			const tx = parseTx(chain.broadcasts[0]);
			expect(tx.ins.map((i) => i.sequence)).toEqual(tx.ins.map(() => 0xfffffffe));
		});

		it('a second tab that still shows the coin cannot spend it after the first tab did', async () => {
			const tabA = await readyWallet();
			const tabB = newWallet();
			await tabB.init();
			await tabB.refresh();
			const dA = await tabA.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			const dB = await tabB.prepareSend({ destination: encodeAddress(new Uint8Array([0, 20, ...new Uint8Array(20).fill(8)])), amount: 30_000n, feeRate: 50 });
			await tabA.send(dA, PASSWORD);
			await expect(tabB.send(dB, PASSWORD)).rejects.toMatchObject({ code: 'send.stale' });
			expect(chain.broadcasts).toHaveLength(1);
			expect(await storage.get('pendingBroadcast')).toBeUndefined();
		});

		it('removes the spent coins from the snapshot at once when the outcome is unknown', async () => {
			const w = await readyWallet();
			const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			chain.broadcastImpl = async () => {
				throw new BackendError('backend.offline');
			};
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
			expect(w.snapshot?.utxos).toEqual([]);
			expect(w.snapshot?.confirmed).toBe(0n);
			expect(w.snapshot?.history.flatMap((h) => h.outputs).some((o) => o.held)).toBe(false);
		});

		it('keeps hiding the spent coins when a refresh runs before the server shows the spend', async () => {
			const w = await readyWallet();
			const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			chain.broadcastImpl = async () => {
				throw new BackendError('backend.offline');
			};
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
			chain.broadcastImpl = async () => 'ff'.repeat(32); // accepted, but never visible in history
			await w.refresh(); // rebroadcast resolves the record
			expect(w.snapshot?.utxos.some((u) => draft.inputs.some((i) => i.txid === u.txid))).toBe(false);
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'send.stale' });
		});

		it('a rejected broadcast leaves the coins spendable', async () => {
			const w = await readyWallet();
			const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			chain.broadcastImpl = async () => {
				throw new BackendError('backend.rejected', 'nope');
			};
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.rejected' });
			chain.broadcastImpl = null;
			await expect(w.send(draft, PASSWORD)).resolves.toHaveLength(64);
		});
	});

	it('signs the draft as it was when send was called, even if the caller mutates it during the KDF', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		const p = w.send(draft, PASSWORD);
		draft.tx.outs[0].value += 1_000n;
		draft.amount += 1_000n;
		draft.inputs[0].value += 1n;
		await p;
		expect(parseTx(chain.broadcasts[0]).outs[0].value).toBe(40_000n);
	});

	describe('after a reload', () => {
		const reload = async () => {
			const w = newWallet();
			await w.init();
			return w;
		};
		const attempt = (w: Awaited<ReturnType<typeof reload>>) =>
			w.prepareSend({ destination: dest, amount: 1_000n, feeRate: 1 });

		it('refuses to prepare or send until a sync of this session has succeeded (first refresh failed)', async () => {
			const a = await readyWallet();
			const draft = await a.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			chain.online = false;
			const b = await reload();
			await b.refresh().catch(() => {});
			expect(b.snapshot?.confirmed).toBe(100_000n); // shown for display
			await expect(attempt(b)).rejects.toMatchObject({ code: 'backend.offline' });
			await expect(b.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
			chain.online = true;
			await b.refresh();
			await expect(attempt(b)).resolves.toBeTruthy();
			await expect(b.send(draft, PASSWORD)).resolves.toHaveLength(64);
		});

		it('refuses while the first refresh is still in flight', async () => {
			await readyWallet();
			chain.getHistory = () => new Promise(() => {});
			const b = await reload();
			await expect(attempt(b)).rejects.toMatchObject({ code: 'backend.offline' });
		});

		it('persists a snapshot without the coins just spent', async () => {
			const w = await readyWallet();
			const draft = await w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
			chain.broadcastImpl = async () => {
				throw new BackendError('backend.offline');
			};
			chain.online = true;
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
			chain.online = false; // the refresh after the failed send cannot rewrite it
			const stored = snapshotFromJson(await storage.get('snapshot'));
			expect(stored?.utxos).toEqual([]);
			expect(stored?.confirmed).toBe(0n);
		});
	});

	describe('draft verification before signing', () => {
		const tampered = async (edit: (d: Awaited<ReturnType<typeof prep>>) => void) => {
			const w = await readyWallet();
			const draft = await prep(w);
			edit(draft);
			await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'send.signFailed' });
			expect(chain.broadcasts).toHaveLength(0);
			expect(await storage.get('pendingBroadcast')).toBeUndefined();
		};
		const prep = (w: Awaited<ReturnType<typeof readyWallet>>) =>
			w.prepareSend({ destination: dest, amount: 40_000n, feeRate: 2 });
		const other = new Uint8Array([0, 20, ...new Uint8Array(20).fill(5)]);

		it('refuses a changed output value', () => tampered((d) => void (d.tx.outs[0].value += 1_000n)));
		it('refuses an extra output', () => tampered((d) => void d.tx.outs.push({ script: other, value: 1_000n })));
		it('refuses a swapped destination script', () => tampered((d) => void (d.tx.outs[0].script = other)));
		it('refuses a change output that is not our change address', () =>
			tampered((d) => void (d.tx.outs[1].script = other)));
		it('refuses a self-consistent draft whose fee exceeds 1000 sat/vB', async () => {
			chain.fund(ownScript('p2wpkh', 0, 1), 10_000_000n, 101);
			const w = await readyWallet();
			const d = await prep(w);
			expect(d.inputs).toHaveLength(1);
			d.fee = 5_000_000n;
			d.total = d.amount + d.fee;
			d.tx.outs[1].value = d.inputs[0].value - d.amount - d.fee; // inputs - outputs === fee holds
			await expect(w.send(d, PASSWORD)).rejects.toMatchObject({ code: 'send.signFailed' });
			expect(chain.broadcasts).toHaveLength(0);
		});

		it('refuses when the vault decrypts to a different wallet than the stored xpubs', async () => {
			const w = await readyWallet();
			const draft = await prep(w);
			const other = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
			await storage.set('vault', {
				version: 1,
				kdf: { name: 'scrypt', N: 131072, r: 8, p: 1 },
				salt: '',
				nonce: '',
				ciphertext: btoa(JSON.stringify([PASSWORD, other]))
			});
			const w2 = newWallet();
			await w2.init();
			await w2.refresh(); // let the start-up sync finish so it does not hold the send lock
			await expect(w2.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'send.signFailed' });
			expect(chain.broadcasts).toHaveLength(0);
		});

		for (const kind of ['p2tr', 'p2sh-p2wpkh', 'p2pkh'] as const) {
			it(`refuses when the stored ${kind} xpub does not belong to the seed, not only the p2wpkh one`, async () => {
				const w = await readyWallet();
				const draft = await prep(w);
				await storage.set('xpubs', { ...TEST_XPUBS, [kind]: TEST_XPUBS.p2wpkh });
				const w2 = newWallet();
				await w2.init();
				await w2.refresh();
				await expect(w2.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'send.signFailed' });
				expect(chain.broadcasts).toHaveLength(0);
			});
		}
	});
});
