import { CHAINS } from '../chains.js';
import { describe, expect, it } from 'vitest';
import { decodeAddress as decodeAddressOn, encodeAddress as encodeAddressOn } from '../grs/address.js';
import { SendError } from '../grs/coinselect.js';
import { deriveOutput as deriveOutputOn } from '../grs/keys.js';
import { verifyInput as verifyInputOn } from '../grs/sign.js';
import { parseTx as parseTxOn } from '../grs/tx.js';
import { discover as discoverOn, fetchTx as fetchTxOn, newDiscoverCache } from './discover.js';
import { FakeChain, ownScript, TEST_SEED, TEST_XPUBS } from './fake-chain.test-util.js';
import { buildDraft, normalizeFeeRate as normalizeFeeRateOn, signDraft as signDraftOn } from './send.js';

const GRS = CHAINS.grs;
const encodeAddress = (script: Uint8Array) => encodeAddressOn(GRS, script);
const decodeAddress = (input: string) => decodeAddressOn(GRS, input);
const deriveOutput = (xpub: string | undefined, kind: Parameters<typeof deriveOutputOn>[2], branch: 0 | 1, index: number) =>
	deriveOutputOn(GRS, xpub!, kind, branch, index);
const parseTx = (raw: Uint8Array) => parseTxOn(GRS, raw);
const verifyInput = (tx: Parameters<typeof verifyInputOn>[1], i: number, prevouts: Parameters<typeof verifyInputOn>[3]) =>
	verifyInputOn(GRS, tx, i, prevouts);
const discover = (backend: FakeChain, xpubs: typeof TEST_XPUBS, cache: ReturnType<typeof newDiscoverCache>) =>
	discoverOn(GRS, backend, xpubs, cache);
const fetchTx = (backend: FakeChain, id: string, cache: ReturnType<typeof newDiscoverCache>) => fetchTxOn(GRS, backend, id, cache);
const normalizeFeeRate = (rate: number) => normalizeFeeRateOn(GRS, rate);
const signDraft = (draft: Parameters<typeof signDraftOn>[1], seed: Uint8Array, prevTxs: Parameters<typeof signDraftOn>[3]) =>
	signDraftOn(GRS, draft, seed, prevTxs);

const dest = encodeAddress(new Uint8Array([0, 20, ...new Uint8Array(20).fill(9)]));

async function funded() {
	const chain = new FakeChain();
	chain.fund(ownScript('p2wpkh', 0, 0), 100_000n, 100);
	chain.fund(ownScript('p2sh-p2wpkh', 0, 0), 60_000n, 101);
	chain.fund(ownScript('p2pkh', 0, 0), 40_000n, 102);
	chain.fund(ownScript('p2wpkh', 1, 0), 10_000n, 103);
	const cache = newDiscoverCache();
	const snapshot = await discover(chain, TEST_XPUBS, cache);
	return { chain, cache, snapshot };
}

async function prevTxsOf(chain: FakeChain, cache: ReturnType<typeof newDiscoverCache>, ids: string[]) {
	return new Map(await Promise.all(ids.map(async (id) => [id, await fetchTx(chain, id, cache)] as const)));
}

describe('buildDraft / signDraft', () => {
	it('builds a signed transaction whose inputs all verify and whose change goes to p2wpkh change index nextIndex', async () => {
		const { chain, cache, snapshot } = await funded();
		const draft = buildDraft({ chain: GRS, snapshot, xpubs: TEST_XPUBS, destination: dest, amount: 150_000n, feeRate: 2 });
		expect(draft.inputs.length).toBeGreaterThan(1);
		expect(draft.amount).toBe(150_000n);
		expect(draft.total).toBe(150_000n + draft.fee);

		const prevTxs = await prevTxsOf(chain, cache, draft.inputs.map((u) => u.txid));
		const raw = signDraft(draft, TEST_SEED, prevTxs);
		const tx = parseTx(raw);
		const prevouts = draft.inputs.map((u) => prevTxs.get(u.txid)!.outs[u.vout]);
		expect(tx.ins).toHaveLength(draft.inputs.length);
		for (let i = 0; i < tx.ins.length; i++) expect(verifyInput(tx, i, prevouts)).toBe(true);

		expect(tx.outs[0]).toEqual({ value: 150_000n, script: decodeAddress(dest).script });
		const change = tx.outs[1];
		const want = deriveOutput(TEST_XPUBS.p2wpkh, 'p2wpkh', 1, snapshot.nextIndex.p2wpkh.change).script;
		expect(change.script).toEqual(want);
		const inTotal = draft.inputs.reduce((s, u) => s + u.value, 0n);
		expect(change.value).toBe(inTotal - 150_000n - draft.fee);
	});

	it('signing does not mutate the draft', async () => {
		const { chain, cache, snapshot } = await funded();
		const draft = buildDraft({ chain: GRS, snapshot, xpubs: TEST_XPUBS, destination: dest, amount: 5_000n, feeRate: 1 });
		const prevTxs = await prevTxsOf(chain, cache, draft.inputs.map((u) => u.txid));
		signDraft(draft, TEST_SEED, prevTxs);
		expect(draft.tx.ins.every((i) => i.witness.length === 0 && i.scriptSig.length === 0)).toBe(true);
	});

	it('signs a draft held behind proxies (as a UI state store would)', async () => {
		const { chain, cache, snapshot } = await funded();
		const draft = buildDraft({ chain: GRS, snapshot, xpubs: TEST_XPUBS, destination: dest, amount: 5_000n, feeRate: 1 });
		const prevTxs = await prevTxsOf(chain, cache, draft.inputs.map((u) => u.txid));
		const deep = <T>(o: T): T =>
			typeof o === 'object' && o !== null && !(o instanceof Uint8Array)
				? (new Proxy(o as object, { get: (t, k) => deep(Reflect.get(t, k)) }) as T)
				: o;
		const raw = signDraft(deep(draft), TEST_SEED, prevTxs);
		expect(parseTx(raw).ins).toHaveLength(draft.inputs.length);
	});

	it('refuses to sign when the key does not match the prevout script', async () => {
		const { chain, cache, snapshot } = await funded();
		const draft = buildDraft({ chain: GRS, snapshot, xpubs: TEST_XPUBS, destination: dest, amount: 5_000n, feeRate: 1 });
		const prevTxs = await prevTxsOf(chain, cache, draft.inputs.map((u) => u.txid));
		draft.inputs[0] = { ...draft.inputs[0], index: draft.inputs[0].index + 5 };
		expect(() => signDraft(draft, TEST_SEED, prevTxs)).toThrowError(
			expect.objectContaining({ code: 'send.signFailed' })
		);
	});

	it('spends everything with amount "max"', async () => {
		const { snapshot } = await funded();
		const draft = buildDraft({ chain: GRS, snapshot, xpubs: TEST_XPUBS, destination: dest, amount: 'max', feeRate: 1 });
		expect(draft.tx.outs).toHaveLength(1);
		expect(draft.inputs).toHaveLength(4);
		expect(draft.total).toBe(210_000n);
		expect(draft.amount + draft.fee).toBe(210_000n);
	});

	it('clamps any fee rate below 1 up to 1 and rejects NaN / Infinity / above 1000', async () => {
		const { snapshot } = await funded();
		const mk = (feeRate: number) =>
			buildDraft({ chain: GRS, snapshot, xpubs: TEST_XPUBS, destination: dest, amount: 5_000n, feeRate });
		for (const low of [0.2, 0, -3]) expect(mk(low).fee).toBe(mk(1).fee);
		expect(normalizeFeeRate(1000)).toBe(1000); // the ceiling itself is allowed (this wallet is just too small to afford it)
		expect(() => mk(1000)).toThrowError(expect.objectContaining({ code: 'send.insufficient' }));
		for (const bad of [1000.5, 5000, Number.NaN, Infinity])
			expect(() => mk(bad)).toThrowError(expect.objectContaining({ code: 'send.feeRate' }));
	});

	it('propagates coin selection errors', async () => {
		const { snapshot } = await funded();
		expect(() =>
			buildDraft({ chain: GRS, snapshot, xpubs: TEST_XPUBS, destination: dest, amount: 9_999_000n, feeRate: 1 })
		).toThrow(SendError);
	});
});
