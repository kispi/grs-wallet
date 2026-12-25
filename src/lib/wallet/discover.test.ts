import { CHAINS } from '../chains.js';
import { describe, expect, it } from 'vitest';
import { discover as discoverOn, newDiscoverCache, snapshotFromJson, snapshotToJson } from './discover.js';
import { encodeAddress as encodeAddressOn } from '../grs/address.js';
import { FakeChain, ownScript, TEST_XPUBS } from './fake-chain.test-util.js';

const GRS = CHAINS.grs;
const encodeAddress = (script: Uint8Array) => encodeAddressOn(GRS, script);
const discover = (backend: FakeChain, xpubs: typeof TEST_XPUBS, cache?: Parameters<typeof discoverOn>[3]) =>
	discoverOn(GRS, backend, xpubs, cache);

const ext = new Uint8Array(22).fill(7); // someone else's script; never derived from the seed

describe('discover against a lying server', () => {
	it('does not advance past the gap when history cites a transaction that does not pay the script', async () => {
		const chain = new FakeChain();
		const unrelated = chain.fund(ext, 1000n, 100);
		const real = chain.getHistory.bind(chain);
		// Claims the unrelated transaction for every change/19 script.
		chain.getHistory = async (script) => {
			const r = await real(script);
			return Buffer.from(script).equals(Buffer.from(ownScript('p2wpkh', 1, 19)))
				? [...r, { txid: unrelated, height: 100 }]
				: r;
		};
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.nextIndex.p2wpkh.change).toBe(0);
		expect(chain.historyCalls).toHaveLength(160);
	});

	it('fails closed instead of scanning without bound when every script claims a paying transaction', async () => {
		const chain = new FakeChain();
		const lane = new Set(Array.from({ length: 2000 }, (_, i) => Buffer.from(ownScript('p2wpkh', 0, i)).toString('hex')));
		chain.getHistory = async (script) => {
			if (!lane.has(Buffer.from(script).toString('hex'))) return [];
			const id = chain.fund(script, 1000n, 100, chain.txs.size);
			return [{ txid: id, height: 100 }];
		};
		await expect(discover(chain, TEST_XPUBS)).rejects.toMatchObject({ code: 'backend.badData' });
	});

	it('rejects an absurdly long history for one script', async () => {
		const chain = new FakeChain();
		chain.getHistory = async () => Array.from({ length: 5001 }, (_, i) => ({ txid: i.toString(16).padStart(64, '0'), height: 1 }));
		await expect(discover(chain, TEST_XPUBS)).rejects.toMatchObject({ code: 'backend.badData' });
	});
});

describe('discover', () => {
	it('scans exactly 4 accounts x 2 chains x 20 scripts for an empty wallet', async () => {
		const chain = new FakeChain();
		const snap = await discover(chain, TEST_XPUBS);
		expect(chain.historyCalls).toHaveLength(160);
		expect(new Set(chain.historyCalls).size).toBe(160);
		expect(snap.confirmed).toBe(0n);
		expect(snap.pending).toBe(0n);
		expect(snap.utxos).toEqual([]);
		expect(snap.nextIndex.p2wpkh).toEqual({ receive: 0, change: 0 });
	});

	it('extends the scan 20 past the last used index', async () => {
		const chain = new FakeChain();
		for (const i of [0, 1, 21]) chain.fund(ownScript('p2wpkh', 0, i), 1000n, 100, i);
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.nextIndex.p2wpkh.receive).toBe(22);
		expect(snap.utxos).toHaveLength(3);
	});

	it('does not find an index beyond the gap limit', async () => {
		const chain = new FakeChain();
		for (const i of [0, 1, 22]) chain.fund(ownScript('p2wpkh', 0, i), 1000n, 100, i);
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.nextIndex.p2wpkh.receive).toBe(2);
		expect(snap.confirmed).toBe(2000n);
	});

	it('computes delta, confirmed and pending by hand, including the legacy account', async () => {
		const chain = new FakeChain();
		const a = chain.fund(ownScript('p2wpkh', 0, 0), 100_000n, 100);
		const b = chain.fund(ownScript('p2pkh', 0, 0), 50_000n, 101);
		const send = chain.addTx({
			ins: [{ txid: a, vout: 0 }],
			outs: [
				{ script: ext, value: 30_000n },
				{ script: ownScript('p2wpkh', 1, 0), value: 69_000n }
			],
			height: 102
		});
		const snap = await discover(chain, TEST_XPUBS);
		const delta = (id: string) => snap.history.find((h) => h.txid === id)!.delta;
		expect(delta(a)).toBe(100_000n);
		expect(delta(b)).toBe(50_000n);
		expect(delta(send)).toBe(-31_000n);
		expect(snap.confirmed).toBe(69_000n + 50_000n);
		expect(snap.pending).toBe(0n);
		expect(snap.utxos.map((u) => u.kind).sort()).toEqual(['p2pkh', 'p2wpkh']);
		expect(snap.nextIndex.p2wpkh).toEqual({ receive: 1, change: 1 });
		expect(snap.nextIndex.p2pkh.receive).toBe(1);
		// where the coins went and where they are now
		const outputs = (id: string) => snap.history.find((h) => h.txid === id)!.outputs;
		const at = (...s: Parameters<typeof ownScript>) => encodeAddress(ownScript(...s));
		expect(outputs(a)).toEqual([{ vout: 0, address: at('p2wpkh', 0, 0), value: 100_000n, own: true, held: false }]);
		expect(outputs(b)).toEqual([{ vout: 0, address: at('p2pkh', 0, 0), value: 50_000n, own: true, held: true }]);
		expect(outputs(send)).toEqual([
			{ vout: 0, address: null, value: 30_000n, own: false, held: false }, // `ext` is not a standard script
			{ vout: 1, address: at('p2wpkh', 1, 0), value: 69_000n, own: true, held: true }
		]);
		// newest first, with block times for confirmed entries
		expect(snap.history.map((h) => h.height)).toEqual([102, 101, 100]);
		expect(snap.history[0].time).toBe(1_600_000_102);
	});

	it('keeps foreign unconfirmed receives pending but own unconfirmed change spendable', async () => {
		const chain = new FakeChain();
		const a = chain.fund(ownScript('p2wpkh', 0, 0), 100_000n, 100);
		const foreign = chain.fund(ownScript('p2wpkh', 0, 1), 5_000n, 0);
		chain.addTx({
			ins: [{ txid: a, vout: 0 }],
			outs: [
				{ script: ext, value: 10_000n },
				{ script: ownScript('p2wpkh', 1, 0), value: 89_000n }
			],
			height: 0
		});
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.utxos.map((u) => u.value)).toEqual([89_000n]);
		expect(snap.utxos.some((u) => u.txid === foreign)).toBe(false);
		expect(snap.confirmed).toBe(0n);
		expect(snap.pending).toBe(5_000n);
	});

	it('does not trust an unconfirmed change-chain output whose inputs are not all ours', async () => {
		const chain = new FakeChain();
		chain.fund(ownScript('p2wpkh', 1, 0), 7_000n, 0); // paid to our change address by a stranger
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.utxos).toEqual([]);
		expect(snap.pending).toBe(7_000n);
	});

	it('de-duplicates UTXOs by outpoint', async () => {
		const chain = new FakeChain();
		chain.fund(ownScript('p2wpkh', 0, 0), 1_000n, 100);
		const real = chain.listUnspent.bind(chain);
		chain.listUnspent = async (s) => {
			const r = await real(s);
			return [...r, ...r];
		};
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.utxos).toHaveLength(1);
		expect(snap.confirmed).toBe(1_000n);
	});

	it('takes UTXO values from the verified transaction, not from the server list', async () => {
		const chain = new FakeChain();
		chain.fund(ownScript('p2wpkh', 0, 0), 1_000n, 100);
		chain.inflateBy = 5_000_000n;
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.utxos.map((u) => u.value)).toEqual([1_000n]);
		expect(snap.confirmed).toBe(1_000n);
	});

	it('drops listed UTXOs that the transaction does not back up', async () => {
		const chain = new FakeChain();
		const id = chain.fund(ownScript('p2wpkh', 0, 0), 1_000n, 100);
		const real = chain.listUnspent.bind(chain);
		chain.listUnspent = async (s) => [
			...(await real(s)),
			{ txid: id, vout: 7, value: 9n, height: 100 }, // no such output
			{ txid: 'ab'.repeat(32), vout: 0, value: 9n, height: 100 } // no such transaction
		];
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.utxos).toHaveLength(1);
		expect(snap.confirmed).toBe(1_000n);
	});

	it('never has more backend calls in flight than the chain allows', async () => {
		const chain = new FakeChain();
		for (let i = 0; i < 10; i++) chain.fund(ownScript('p2wpkh', 0, i), 1000n, 100 + i, i);
		await discover(chain, TEST_XPUBS);
		expect(chain.maxInFlight).toBeGreaterThan(1);
		expect(chain.maxInFlight).toBeLessThanOrEqual(CHAINS.grs.maxInFlight);
	});

	it('reuses a cache across runs instead of refetching transactions', async () => {
		const chain = new FakeChain();
		chain.fund(ownScript('p2wpkh', 0, 0), 1000n, 100);
		const cache = newDiscoverCache();
		await discover(chain, TEST_XPUBS, cache);
		const fetched = chain.txs.size;
		let calls = 0;
		const real = chain.getTransaction.bind(chain);
		chain.getTransaction = async (id) => (calls++, real(id));
		await discover(chain, TEST_XPUBS, cache);
		expect(fetched).toBe(1);
		expect(calls).toBe(0);
	});

	it('survives a JSON round trip', async () => {
		const chain = new FakeChain();
		chain.fund(ownScript('p2wpkh', 0, 0), 1234n, 100);
		const snap = await discover(chain, TEST_XPUBS);
		const json = JSON.parse(JSON.stringify(snapshotToJson(snap)));
		expect(snapshotFromJson(json)).toEqual(snap);
		expect(snapshotFromJson({ nonsense: true })).toBeNull();
	});

	it('leaves out what a stranger paid to others in the same transaction', async () => {
		const chain = new FakeChain();
		chain.addTx({
			ins: [{ txid: '22'.repeat(32), vout: 0 }],
			outs: [{ script: ext, value: 9n }, { script: ownScript('p2wpkh', 0, 0), value: 1000n }],
			height: 100
		});
		const snap = await discover(chain, TEST_XPUBS);
		expect(snap.history[0].outputs.map((o) => o.value)).toEqual([1000n]);
	});

	it('loads a snapshot stored before outputs were recorded', async () => {
		const chain = new FakeChain();
		chain.fund(ownScript('p2wpkh', 0, 0), 1234n, 100);
		const json = JSON.parse(JSON.stringify(snapshotToJson(await discover(chain, TEST_XPUBS))));
		for (const h of json.history) delete h.outputs;
		expect(snapshotFromJson(json)!.history[0].outputs).toEqual([]);
	});
});
