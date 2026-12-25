// Test-only: a small in-memory chain model behind the ChainBackend interface. Never import from app code.
import { BackendError, type ChainBackend, type ConnectionStatus } from '../backend/types.js';
import { CHAINS, type Chain } from '../chains.js';
import { accountXpubs, deriveOutput, mnemonicToSeed, type AccountKind } from '../grs/keys.js';
import { parseTx, serializeTx, txid, type Tx } from '../grs/tx.js';

// Public BIP39 test vector; holds nothing.
export const TEST_MNEMONIC =
	'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
export const TEST_SEED = mnemonicToSeed(TEST_MNEMONIC);
export const xpubsOf = (chain: Chain) => accountXpubs(chain, TEST_SEED) as Record<AccountKind, string>;
export const TEST_XPUBS = xpubsOf(CHAINS.grs);

export const ownScript = (kind: AccountKind, branch: 0 | 1, index: number, chain: Chain = CHAINS.grs): Uint8Array =>
	deriveOutput(chain, xpubsOf(chain)[kind], kind, branch, index).script;

const hex = (b: Uint8Array): string => Buffer.from(b).toString('hex');
const EXTERNAL_PREV = '11'.repeat(32);

export interface FakeTxSpec {
	ins: { txid: string; vout: number }[];
	outs: { script: Uint8Array; value: bigint }[];
	/** 0 = unconfirmed. */
	height: number;
}

export class FakeChain implements ChainBackend {
	constructor(readonly chain: Chain = CHAINS.grs) {}

	txs = new Map<string, { raw: Uint8Array; tx: Tx; height: number }>();
	historyCalls: string[] = [];
	broadcasts: Uint8Array[] = [];
	inFlight = 0;
	maxInFlight = 0;
	/** Added to every listUnspent value, to model a lying server. */
	inflateBy = 0n;
	feeRate = 2;
	estimate: number | null = null;
	online = true;
	broadcastImpl: ((raw: Uint8Array) => Promise<string>) | null = null;
	private statusCb: ((s: ConnectionStatus) => void) | null = null;
	private blockCb: ((h: number) => void) | null = null;

	/** A transaction paying `value` to `script` from an outpoint nobody here knows. */
	fund(script: Uint8Array, value: bigint, height: number, vout = 0): string {
		return this.addTx({
			ins: [{ txid: EXTERNAL_PREV + '', vout: this.txs.size + vout }],
			outs: [{ script, value }],
			height
		});
	}

	addTx(spec: FakeTxSpec): string {
		const tx: Tx = {
			version: 2,
			ins: spec.ins.map((i) => ({
				txid: i.txid,
				vout: i.vout,
				sequence: 0xfffffffe,
				scriptSig: new Uint8Array(0),
				witness: []
			})),
			outs: spec.outs.map((o) => ({ ...o })),
			locktime: 0
		};
		const id = txid(this.chain, tx);
		this.txs.set(id, { raw: serializeTx(tx), tx, height: spec.height });
		return id;
	}

	private spent(): Set<string> {
		const s = new Set<string>();
		for (const { tx } of this.txs.values()) for (const i of tx.ins) s.add(`${i.txid}:${i.vout}`);
		return s;
	}

	private async tick(): Promise<void> {
		if (!this.online) throw new BackendError('backend.offline');
		this.inFlight++;
		this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
		await new Promise((r) => setTimeout(r, 0));
		this.inFlight--;
	}

	async connect(): Promise<void> {
		this.statusCb?.('connected');
	}
	close(): void {}
	onNewBlock(cb: (h: number) => void): void {
		this.blockCb = cb;
	}
	onStatus(cb: (s: ConnectionStatus) => void): void {
		this.statusCb = cb;
	}
	emitBlock(h: number): void {
		this.blockCb?.(h);
	}

	async getHistory(script: Uint8Array) {
		this.historyCalls.push(hex(script));
		await this.tick();
		const want = hex(script);
		const out: { txid: string; height: number }[] = [];
		for (const [id, { tx, height }] of this.txs) {
			const pays = tx.outs.some((o) => hex(o.script) === want);
			const spends = tx.ins.some((i) => {
				const prev = this.txs.get(i.txid)?.tx.outs[i.vout];
				return prev !== undefined && hex(prev.script) === want;
			});
			if (pays || spends) out.push({ txid: id, height });
		}
		return out;
	}

	async listUnspent(script: Uint8Array) {
		await this.tick();
		const want = hex(script);
		const spent = this.spent();
		const out: { txid: string; vout: number; value: bigint; height: number }[] = [];
		for (const [id, { tx, height }] of this.txs)
			tx.outs.forEach((o, vout) => {
				if (hex(o.script) === want && !spent.has(`${id}:${vout}`))
					out.push({ txid: id, vout, value: o.value + this.inflateBy, height });
			});
		return out;
	}

	async getTransaction(id: string): Promise<Uint8Array> {
		await this.tick();
		const t = this.txs.get(id);
		if (!t) throw new BackendError('backend.badData', 'no such transaction');
		return t.raw;
	}

	async getBlockTime(height: number): Promise<number> {
		await this.tick();
		return 1_600_000_000 + height;
	}

	async getBlockHash(): Promise<string> {
		await this.tick();
		return this.chain.genesisHash;
	}

	async broadcast(raw: Uint8Array): Promise<string> {
		this.broadcasts.push(raw);
		if (this.broadcastImpl) return this.broadcastImpl(raw);
		await this.tick();
		const tx = parseTx(this.chain, raw);
		const id = txid(this.chain, tx);
		this.txs.set(id, { raw, tx, height: 0 });
		return id;
	}

	async relayFeeRate(): Promise<number> {
		await this.tick();
		return this.feeRate;
	}

	async estimateFeeRate(): Promise<number | null> {
		await this.tick();
		return this.estimate;
	}

	private serverCb: (() => void) | null = null;
	onServerChange(cb: () => void): void {
		this.serverCb = cb;
	}
	changeServer(): void {
		this.serverCb?.();
	}
}
