import type { Chain } from '../chains.js';

export interface TxIn {
	/** Previous txid in display (byte-reversed) hex. */
	txid: string;
	vout: number;
	sequence: number;
	scriptSig: Uint8Array;
	witness: Uint8Array[];
}
export interface TxOut {
	value: bigint;
	script: Uint8Array;
}
export interface Tx {
	version: number;
	ins: TxIn[];
	outs: TxOut[];
	locktime: number;
}

export class TxError extends Error {
	code = 'tx.invalid' as const;
	constructor(detail: string) {
		super(`tx.invalid: ${detail}`);
		this.name = 'TxError';
	}
}

const MAX_ITEMS = 100_000;

class Reader {
	pos = 0;
	private buf: Uint8Array;
	private view: DataView;
	constructor(buf: Uint8Array) {
		this.buf = buf;
		this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	}
	get remaining(): number {
		return this.buf.length - this.pos;
	}
	need(n: number): void {
		if (n < 0 || this.remaining < n) throw new TxError('truncated');
	}
	bytes(n: number): Uint8Array {
		this.need(n);
		const out = this.buf.slice(this.pos, this.pos + n);
		this.pos += n;
		return out;
	}
	u8(): number {
		this.need(1);
		return this.buf[this.pos++];
	}
	u32(): number {
		this.need(4);
		const v = this.view.getUint32(this.pos, true);
		this.pos += 4;
		return v;
	}
	i32(): number {
		this.need(4);
		const v = this.view.getInt32(this.pos, true);
		this.pos += 4;
		return v;
	}
	u64(): bigint {
		this.need(8);
		const v = this.view.getBigUint64(this.pos, true);
		this.pos += 8;
		return v;
	}
	/** Canonical compact-size integer. */
	varint(): number {
		const first = this.u8();
		if (first < 0xfd) return first;
		let v: number;
		let min: number;
		if (first === 0xfd) {
			this.need(2);
			v = this.view.getUint16(this.pos, true);
			this.pos += 2;
			min = 0xfd;
		} else if (first === 0xfe) {
			v = this.u32();
			min = 0x10000;
		} else {
			const big = this.u64();
			if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new TxError('varint too large');
			v = Number(big);
			min = 0x100000000;
		}
		if (v < min) throw new TxError('non-canonical varint');
		return v;
	}
	/** Length-prefixed byte string; the length is checked against the bytes left. */
	varBytes(): Uint8Array {
		return this.bytes(this.varint());
	}
	/** Item count, bounded so a hostile count cannot allocate or loop for long. */
	count(): number {
		const n = this.varint();
		if (n > MAX_ITEMS || n > this.remaining) throw new TxError('count exceeds data');
		return n;
	}
}

const hexToBytes = (h: string): Uint8Array => {
	const out = new Uint8Array(h.length / 2);
	for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
	return out;
};
const bytesToHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

const SEGWIT_FLAG = 0x01;
/** Litecoin's MimbleWimble extension block data, which follows the witnesses. */
const MWEB_FLAG = 0x08;

export function parseTx(chain: Chain, raw: Uint8Array): Tx {
	const r = new Reader(raw);
	const version = r.i32();
	let segwit = false;
	let mweb = false;
	if (raw[r.pos] === 0x00) {
		// Marker byte: a transaction with canonical inputs never has a zero count, so this announces extra data.
		r.u8();
		const flags = r.u8();
		const allowed = chain.mweb ? SEGWIT_FLAG | MWEB_FLAG : chain.hrp === null ? 0 : SEGWIT_FLAG;
		if (flags === 0 || (flags & ~allowed) !== 0) throw new TxError('bad segwit flag');
		segwit = (flags & SEGWIT_FLAG) !== 0;
		mweb = (flags & MWEB_FLAG) !== 0;
	}
	const ins: TxIn[] = [];
	const nIn = r.count();
	if (nIn === 0) throw new TxError('no inputs');
	for (let i = 0; i < nIn; i++) {
		const txid = bytesToHex(r.bytes(32).reverse());
		const vout = r.u32();
		const scriptSig = r.varBytes();
		const sequence = r.u32();
		ins.push({ txid, vout, sequence, scriptSig, witness: [] });
	}
	const outs: TxOut[] = [];
	const nOut = r.count();
	for (let i = 0; i < nOut; i++) {
		const value = r.u64();
		outs.push({ value, script: r.varBytes() });
	}
	if (segwit) {
		let any = false;
		for (const input of ins) {
			const n = r.count();
			for (let i = 0; i < n; i++) input.witness.push(r.varBytes());
			if (n > 0) any = true;
		}
		if (!any) throw new TxError('superfluous witness flag');
	}
	// The MWEB data is opaque here: it is not part of the txid and this wallet never creates any. It is whatever lies
	// between the witnesses and the locktime, which is the last four bytes.
	if (mweb) {
		if (r.remaining <= 4) throw new TxError('truncated');
		r.bytes(r.remaining - 4);
	}
	const locktime = r.u32();
	if (r.remaining !== 0) throw new TxError('trailing bytes');
	return { version, ins, outs, locktime };
}

function varintBytes(n: number): number[] {
	if (n < 0xfd) return [n];
	if (n <= 0xffff) return [0xfd, n & 0xff, n >>> 8];
	if (n <= 0xffffffff) return [0xfe, n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, n >>> 24];
	const out = [0xff];
	let big = BigInt(n);
	for (let i = 0; i < 8; i++, big >>= 8n) out.push(Number(big & 0xffn));
	return out;
}

class Writer {
	private parts: number[] = [];
	bytes(b: ArrayLike<number>): void {
		for (let i = 0; i < b.length; i++) this.parts.push(b[i]);
	}
	u32(n: number): void {
		this.parts.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
	}
	u64(v: bigint): void {
		for (let i = 0; i < 8; i++, v >>= 8n) this.parts.push(Number(v & 0xffn));
	}
	varint(n: number): void {
		this.bytes(varintBytes(n));
	}
	varBytes(b: Uint8Array): void {
		this.varint(b.length);
		this.bytes(b);
	}
	done(): Uint8Array {
		return Uint8Array.from(this.parts);
	}
}

const hasWitness = (tx: Tx): boolean => tx.ins.some((i) => i.witness.length > 0);

export function serializeTx(tx: Tx, withWitness = true): Uint8Array {
	const segwit = withWitness && hasWitness(tx);
	const w = new Writer();
	w.u32(tx.version >>> 0);
	if (segwit) w.bytes([0x00, 0x01]);
	w.varint(tx.ins.length);
	for (const i of tx.ins) {
		w.bytes(hexToBytes(i.txid).reverse());
		w.u32(i.vout);
		w.varBytes(i.scriptSig);
		w.u32(i.sequence);
	}
	w.varint(tx.outs.length);
	for (const o of tx.outs) {
		w.u64(o.value);
		w.varBytes(o.script);
	}
	if (segwit) {
		for (const i of tx.ins) {
			w.varint(i.witness.length);
			for (const item of i.witness) w.varBytes(item);
		}
	}
	w.u32(tx.locktime);
	return w.done();
}

/** `chain.txHash` of the serialization without witness (or MWEB) data, byte-reversed hex. */
export function txid(chain: Chain, tx: Tx): string {
	return bytesToHex(chain.txHash(serializeTx(tx, false)).reverse());
}

/** ceil(weight / 4), weight = 3 * base size + total size. */
export function vsize(tx: Tx): number {
	const base = serializeTx(tx, false).length;
	const total = serializeTx(tx, true).length;
	return Math.ceil((base * 3 + total) / 4);
}
