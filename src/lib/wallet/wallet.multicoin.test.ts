import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendError, DEFAULT_SERVER } from '../backend/types.js';
import { CHAIN_IDS, CHAINS, type ChainId } from '../chains.js';
import { encodeAddress } from '../grs/address.js';
import { deriveOutput } from '../grs/keys.js';
import { verifyInput } from '../grs/sign.js';
import { parseTx, txid } from '../grs/tx.js';
import { settings } from '../settings.svelte.js';
import { storage } from '../storage.js';
import { FakeChain, ownScript, TEST_MNEMONIC, TEST_SEED, TEST_XPUBS, xpubsOf } from './fake-chain.test-util.js';
import { signDraft } from './send.js';
import { createWallet } from './wallet.svelte.js';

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

const PASSWORD = 'correct horse battery';
const OTHER_MNEMONIC = 'legal winner thank year wave sausage worth useful legal winner thank yellow';

/** 1 coin on each chain; Dogecoin amounts are larger so that its fees and dust limit fit. */
const FUNDS: Record<ChainId, bigint> = { grs: 100_000n, btc: 200_000n, ltc: 300_000n, doge: 5_000_000_000n };
const SPEND: Record<ChainId, bigint> = { grs: 40_000n, btc: 50_000n, ltc: 60_000n, doge: 1_000_000_000n };

let fakes: Record<ChainId, FakeChain>;
let created: { id: ChainId; servers: readonly string[] }[];

const newWallet = () =>
	createWallet({
		createBackend: (chain, servers) => {
			created.push({ id: chain.id, servers: [...servers] });
			return fakes[chain.id];
		}
	});

/** Someone else's address on a chain. */
const dest = (id: ChainId, n = 9) =>
	encodeAddress(
		CHAINS[id],
		CHAINS[id].hrp
			? new Uint8Array([0, 20, ...new Uint8Array(20).fill(n)])
			: new Uint8Array([0x76, 0xa9, 20, ...new Uint8Array(20).fill(n), 0x88, 0xac])
	);

async function readyWallet() {
	const w = newWallet();
	await w.init();
	await w.create(TEST_MNEMONIC, PASSWORD);
	await w.refresh();
	return w;
}

/** A wallet as a version from before there were other coins stored it. */
async function oldStorage() {
	await storage.set('vault', {
		version: 1,
		kdf: { name: 'scrypt', N: 131072, r: 8, p: 1 },
		salt: '',
		nonce: '',
		ciphertext: btoa(JSON.stringify([PASSWORD, TEST_MNEMONIC]))
	});
	await storage.set('xpubs', TEST_XPUBS);
}

const select = async (w: ReturnType<typeof newWallet>, id: ChainId) => {
	w.selectChain(id);
	await w.refresh();
};

// Each sync asks for well over a hundred scripts, a timer tick apiece.
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
	// Settings (the selected coin, chosen servers) persist across wallet instances as they do in a browser.
	const stored = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (k: string) => stored.get(k) ?? null,
		setItem: (k: string, v: string) => void stored.set(k, v),
		removeItem: (k: string) => void stored.delete(k)
	});
	fakes = {} as Record<ChainId, FakeChain>;
	for (const id of CHAIN_IDS) {
		const chain = CHAINS[id];
		fakes[id] = new FakeChain(chain);
		fakes[id].feeRate = chain.fee.min;
		fakes[id].fund(ownScript(chain.primaryKind, 0, 0, chain), FUNDS[id], 100);
	}
	created = [];
	settings.coin = 'grs';
});
afterEach(async () => {
	await storage.clear();
	settings.coin = 'grs';
	for (const id of CHAIN_IDS) settings.setServer(id, null);
	vi.unstubAllGlobals();
});

describe('coins of a new wallet', () => {
	it('turns every coin on and connects each only when it is first selected', async () => {
		const w = await readyWallet();
		expect(created).toEqual([{ id: 'grs', servers: [DEFAULT_SERVER] }]);
		for (const id of CHAIN_IDS) {
			const chain = CHAINS[id];
			await select(w, id);
			expect(w.chain).toBe(chain);
			expect(w.enabled).toBe(true);
			expect(w.synced).toBe(true);
			expect(w.snapshot?.confirmed).toBe(FUNDS[id]);
			const kind = chain.primaryKind;
			expect(w.receiveAddress(kind)).toBe(deriveOutput(chain, xpubsOf(chain)[kind], kind, 0, 1).address);
		}
		expect(created.map((c) => c.id)).toEqual(['grs', 'btc', 'ltc', 'doge']);
		expect(created[1].servers).toEqual(CHAINS.btc.servers);
		// Going back does not open another connection.
		await select(w, 'btc');
		expect(created).toHaveLength(4);
	});

	it('keeps Groestlcoin under the old keys and the other coins under suffixed ones', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		expect(await storage.get('xpubs')).toEqual(TEST_XPUBS);
		for (const id of ['btc', 'ltc', 'doge'] as const) {
			expect(await storage.get(`xpubs:${id}`)).toMatchObject({ xpubs: xpubsOf(CHAINS[id]) });
		}
		expect(await storage.get('snapshot')).toBeDefined();
		expect(await storage.get('snapshot:btc')).toBeDefined();
	});

	it('remembers the selected coin', async () => {
		const w = await readyWallet();
		await select(w, 'ltc');
		const again = newWallet();
		await again.init();
		expect(again.chain.id).toBe('ltc');
		expect(again.snapshot?.confirmed).toBe(FUNDS.ltc);
		expect(created.at(-1)?.id).toBe('ltc');
	});

	it('offers only p2pkh for Dogecoin', async () => {
		const w = await readyWallet();
		await select(w, 'doge');
		expect(w.receiveAddress('p2pkh')[0]).toBe('D');
		expect(() => w.receiveAddress('p2wpkh')).toThrow();
		expect(() => w.receiveAddress('p2sh-p2wpkh')).toThrow();
	});
});

describe('sending on each coin', () => {
	it.each(CHAIN_IDS)('%s: signs, broadcasts, and sends change to the coin primary kind', async (id) => {
		const chain = CHAINS[id];
		const w = await readyWallet();
		await select(w, id);
		const draft = await w.prepareSend({ destination: dest(id), amount: SPEND[id] });
		expect(draft.chain).toBe(id);
		// The default rate is the chain floor here: the server asks for less and estimates nothing.
		const atFloor = await w.prepareSend({ destination: dest(id), amount: SPEND[id], feeRate: chain.fee.floor });
		expect(draft.fee).toBe(atFloor.fee);
		const sent = await w.send(draft, PASSWORD);
		expect(fakes[id].broadcasts).toHaveLength(1);
		const tx = parseTx(chain, fakes[id].broadcasts[0]);
		expect(txid(chain, tx)).toBe(sent);
		const prevouts = draft.inputs.map((u) => ({ value: u.value, script: u.script }));
		tx.ins.forEach((_, i) => expect(verifyInput(chain, tx, i, prevouts)).toBe(true));
		expect(tx.outs[1].script).toEqual(ownScript(chain.primaryKind, 1, 0, chain));
		for (const other of CHAIN_IDS) if (other !== id) expect(fakes[other].broadcasts).toHaveLength(0);
	});

	it('takes the default fee rate from the estimate, within the ceiling of the coin', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		const at = async (feeRate?: number) => (await w.prepareSend({ destination: dest('btc'), amount: 1_000n, feeRate })).fee;
		fakes.btc.estimate = 12;
		expect(await at()).toBe(await at(12));
		fakes.btc.estimate = 100_000;
		expect(await at()).toBe(await at(200));
		fakes.btc.estimate = null;
		expect(await at()).toBe(await at(1));
	});

	it('refuses an output under the dust limit of the coin', async () => {
		const w = await readyWallet();
		for (const id of ['ltc', 'doge'] as const) {
			await select(w, id);
			await expect(w.prepareSend({ destination: dest(id), amount: CHAINS[id].dust - 1n })).rejects.toMatchObject({
				code: 'send.dust'
			});
		}
	});

	it('refuses a draft of another coin', async () => {
		const w = await readyWallet();
		const draft = await w.prepareSend({ destination: dest('grs'), amount: SPEND.grs });
		await select(w, 'btc');
		await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'send.stale' });
		for (const id of CHAIN_IDS) expect(fakes[id].broadcasts).toHaveLength(0);
		expect(() => signDraft(CHAINS.btc, draft, TEST_SEED, new Map())).toThrow(expect.objectContaining({ code: 'send.signFailed' }));
		// Back on its own coin it is still good.
		await select(w, 'grs');
		await expect(w.send(draft, PASSWORD)).resolves.toHaveLength(64);
	});

	it('sends the draft coin even if another coin is selected while the send is running', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		const draft = await w.prepareSend({ destination: dest('btc'), amount: SPEND.btc });
		const sending = w.send(draft, PASSWORD);
		w.selectChain('grs');
		await sending;
		expect(fakes.btc.broadcasts).toHaveLength(1);
		expect(fakes.grs.broadcasts).toHaveLength(0);
	});

	it('keeps the unanswered payment of one coin from blocking another, and finishes it later', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		const draft = await w.prepareSend({ destination: dest('btc'), amount: SPEND.btc });
		fakes.btc.broadcastImpl = async () => {
			throw new BackendError('backend.offline');
		};
		await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
		expect(await storage.get('pendingBroadcast:btc')).toBeDefined();
		expect(await storage.get('pendingBroadcast')).toBeUndefined();
		expect(await w.hasPendingSend()).toBe(true);
		await expect(w.prepareSend({ destination: dest('btc'), amount: 1_000n })).rejects.toMatchObject({ code: 'send.inProgress' });

		fakes.btc.online = false; // so nothing resolves it while Groestlcoin is used
		w.selectChain('grs');
		const other = await w.prepareSend({ destination: dest('grs'), amount: SPEND.grs });
		await w.send(other, PASSWORD);
		expect(fakes.grs.broadcasts).toHaveLength(1);
		expect(await storage.get('pendingBroadcast:btc')).toBeDefined();

		fakes.btc.online = true;
		fakes.btc.broadcastImpl = null;
		await select(w, 'btc');
		expect(await storage.get('pendingBroadcast:btc')).toBeUndefined();
		expect(fakes.btc.broadcasts).toHaveLength(2);
		expect(fakes.btc.broadcasts[1]).toEqual(fakes.btc.broadcasts[0]);
		expect(fakes.grs.broadcasts).toHaveLength(1);
	});

	it('refuses to wipe or replace while another coin is sending', async () => {
		const w = await readyWallet();
		await select(w, 'ltc');
		const draft = await w.prepareSend({ destination: dest('ltc'), amount: SPEND.ltc });
		let release!: () => void;
		const held = new Promise<void>((r) => (release = r));
		fakes.ltc.broadcastImpl = async (raw) => {
			await held;
			return txid(CHAINS.ltc, parseTx(CHAINS.ltc, raw));
		};
		const sending = w.send(draft, PASSWORD);
		w.selectChain('grs');
		await vi.waitFor(() => expect(fakes.ltc.broadcasts).toHaveLength(1), { timeout: 10_000 });
		await expect(w.wipe(PASSWORD)).rejects.toMatchObject({ code: 'send.inProgress' });
		await expect(w.create(OTHER_MNEMONIC, PASSWORD)).rejects.toMatchObject({ code: 'send.inProgress' });
		expect(await storage.get('xpubs')).toEqual(TEST_XPUBS);
		expect(await storage.get('pendingBroadcast:ltc')).toBeDefined();
		release();
		await sending;
		await w.wipe(PASSWORD);
		expect(w.phase).toBe('empty');
	});

	it("refuses to wipe while another tab holds any coin's send lock", async () => {
		const w = await readyWallet();
		for (const name of ['grs-wallet-send', 'grs-wallet-send:btc', 'grs-wallet-send:doge']) {
			vi.stubGlobal('navigator', {
				locks: { request: async (n: string, _o: unknown, cb: (l: unknown) => unknown) => cb(n === name ? null : {}) }
			});
			await expect(w.wipe(PASSWORD)).rejects.toMatchObject({ code: 'send.inProgress' });
		}
		vi.unstubAllGlobals();
		expect(await storage.get('vault')).toBeDefined();
	});
});

describe('wipe and replace', () => {
	it('clears every coin and goes back to the default coin', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		await storage.set('pendingBroadcast:doge', { txid: 'ab'.repeat(32), raw: '00', outpoints: [] });
		expect(await w.hasPendingSend()).toBe(true);
		await w.wipe(PASSWORD);
		expect(w.chain.id).toBe('btc');
		expect(w.snapshot).toBeNull();
		for (const key of ['vault', 'xpubs', 'snapshot', 'xpubs:btc', 'snapshot:btc', 'xpubs:doge', 'pendingBroadcast:doge']) {
			expect(await storage.get(key), key).toBeUndefined();
		}
	});

	it('replaces the addresses, history and pending payments of every coin', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		const before = w.receiveAddress('p2wpkh');
		await storage.set('pendingBroadcast:ltc', { txid: 'ab'.repeat(32), raw: '00', outpoints: [] });
		await w.create(OTHER_MNEMONIC, PASSWORD);
		expect(w.receiveAddress('p2wpkh')).not.toBe(before);
		await w.refresh();
		expect(w.snapshot?.confirmed).toBe(0n);
		expect(await storage.get('pendingBroadcast:ltc')).toBeUndefined();
		w.selectChain('ltc');
		expect(w.snapshot).toBeNull();
	});
});

describe('a wallet stored by an older version', () => {
	it('opens on Groestlcoin when the selected coin is not turned on', async () => {
		await oldStorage();
		settings.coin = 'btc';
		const w = newWallet();
		await w.init();
		expect(w.chain.id).toBe('grs');
		expect(w.enabled).toBe(true);
	});

	it('opens untouched and turns the other coins on with the password', async () => {
		await oldStorage();
		const vault = await storage.get('vault');
		const w = newWallet();
		await w.init();
		expect(w.phase).toBe('ready');
		await w.refresh();
		expect(w.chain.id).toBe('grs');
		expect(w.enabled).toBe(true);
		expect(w.snapshot?.confirmed).toBe(FUNDS.grs);

		w.selectChain('btc');
		expect(w.enabled).toBe(false);
		expect(w.snapshot).toBeNull();
		expect(() => w.receiveAddress('p2wpkh')).toThrow();
		await expect(w.prepareSend({ destination: dest('btc'), amount: 1_000n })).rejects.toMatchObject({ code: 'backend.offline' });
		w.reconnect();
		expect(created.map((c) => c.id)).toEqual(['grs']);

		await expect(w.enableCoins('wrong password!')).rejects.toMatchObject({ code: 'vault.wrongPassword' });
		expect(await storage.get('xpubs:btc')).toBeUndefined();
		expect(w.enabled).toBe(false);

		await w.enableCoins(PASSWORD);
		expect(w.enabled).toBe(true);
		await w.refresh();
		expect(w.snapshot?.confirmed).toBe(FUNDS.btc);
		for (const id of ['btc', 'ltc', 'doge'] as const) {
			expect(await storage.get(`xpubs:${id}`)).toEqual({
				vault: (vault as { ciphertext: string }).ciphertext,
				xpubs: xpubsOf(CHAINS[id])
			});
		}
		expect(await storage.get('vault')).toEqual(vault);
		expect(await storage.get('xpubs')).toEqual(TEST_XPUBS);

		const again = newWallet();
		await again.init();
		expect(again.chain.id).toBe('btc');
		expect(again.enabled).toBe(true);
	});

	it('turns nothing on when the seed does not reproduce the stored GRS addresses', async () => {
		await oldStorage();
		await storage.set('xpubs', { ...TEST_XPUBS, p2pkh: TEST_XPUBS.p2wpkh });
		const w = newWallet();
		await w.init();
		w.selectChain('btc');
		await expect(w.enableCoins(PASSWORD)).rejects.toMatchObject({ code: 'wallet.corrupt' });
		expect(w.enabled).toBe(false);
		for (const id of ['btc', 'ltc', 'doge']) expect(await storage.get(`xpubs:${id}`)).toBeUndefined();
	});

	it('turns nothing on when another tab replaced the wallet meanwhile', async () => {
		await oldStorage();
		const w = newWallet();
		await w.init();
		w.selectChain('btc');
		const elsewhere = newWallet();
		await elsewhere.init();
		await elsewhere.create(OTHER_MNEMONIC, PASSWORD);
		const current = await storage.get('xpubs:btc');
		await expect(w.enableCoins(PASSWORD)).rejects.toMatchObject({ code: 'wallet.changed' });
		expect(await storage.get('xpubs:btc')).toEqual(current);
	});

	it('never shows what was left for a wallet the old version has since replaced', async () => {
		// A new version turned every coin on, then an old version (which knows only the GRS keys) replaced the wallet.
		const first = newWallet();
		await first.init();
		await first.create(OTHER_MNEMONIC, PASSWORD);
		await select(first, 'btc');
		await storage.set('pendingBroadcast:btc', { txid: 'ab'.repeat(32), raw: '00', outpoints: [] });
		await oldStorage();

		const w = newWallet();
		await w.init();
		expect(w.chain.id).toBe('grs');
		w.selectChain('btc');
		expect(w.enabled).toBe(false);
		expect(w.snapshot).toBeNull();
		await w.enableCoins(PASSWORD);
		expect(w.receiveAddress('p2wpkh')).toBe('bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu');
		expect(await storage.get('pendingBroadcast:btc')).toBeUndefined();
	});
});

describe('server per coin', () => {
	it('uses the chosen server of the coin alone, and nothing else changes', async () => {
		const w = await readyWallet();
		settings.setServer('btc', 'wss://mine.example.test:50004');
		await select(w, 'btc');
		expect(created.at(-1)).toEqual({ id: 'btc', servers: ['wss://mine.example.test:50004'] });
		expect(settings.serverUrl).toBe(DEFAULT_SERVER);
		settings.setServer('btc', null);
		w.reconnect('btc');
		expect(created.at(-1)).toEqual({ id: 'btc', servers: CHAINS.btc.servers });
	});

	it('is not synced after the connection moves to another server, until the next sync', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		fakes.btc.changeServer();
		expect(w.synced).toBe(false);
		await expect(w.prepareSend({ destination: dest('btc'), amount: 1_000n })).rejects.toMatchObject({ code: 'backend.offline' });
		await w.refresh();
		expect(w.synced).toBe(true);
	});

	it('refuses to sign when the server changes while the password is being checked', async () => {
		const w = await readyWallet();
		await select(w, 'btc');
		const draft = await w.prepareSend({ destination: dest('btc'), amount: SPEND.btc });
		const real = fakes.btc.listUnspent.bind(fakes.btc);
		fakes.btc.listUnspent = async (script) => {
			const rows = await real(script);
			fakes.btc.changeServer();
			return rows;
		};
		await expect(w.send(draft, PASSWORD)).rejects.toMatchObject({ code: 'backend.offline' });
		expect(fakes.btc.broadcasts).toHaveLength(0);
		expect(await storage.get('pendingBroadcast:btc')).toBeUndefined();
	});
});
