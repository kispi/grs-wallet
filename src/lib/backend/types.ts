export type ConnectionStatus = 'connecting' | 'connected' | 'offline';

export type BackendErrorCode =
	| 'backend.offline'
	| 'backend.timeout'
	| 'backend.badData'
	| 'backend.rejected';

export class BackendError extends Error {
	code: BackendErrorCode;
	detail?: string;
	constructor(code: BackendErrorCode, detail?: string) {
		super(detail ? `${code}: ${detail}` : code);
		this.name = 'BackendError';
		this.code = code;
		this.detail = detail;
	}
}

export interface ChainBackend {
	connect(): Promise<void>;
	close(): void;
	/** height <= 0: unconfirmed. */
	getHistory(script: Uint8Array): Promise<{ txid: string; height: number }[]>;
	listUnspent(
		script: Uint8Array
	): Promise<{ txid: string; vout: number; value: bigint; height: number }[]>;
	/** Throws backend.badData if the returned bytes do not hash to the requested txid. */
	getTransaction(txid: string): Promise<Uint8Array>;
	/** Block timestamp: uint32 LE at offset 68 of the 80-byte header. */
	getBlockTime(height: number): Promise<number>;
	/** Hash of the block at `height`, computed locally from the server's 80-byte header. */
	getBlockHash(height: number): Promise<string>;
	/** Throws backend.rejected (detail = server message) if the network refuses the transaction. */
	broadcast(raw: Uint8Array): Promise<string>;
	/** sat/vB, rounded up, at least 1. */
	relayFeeRate(): Promise<number>;
	/** Fires with the tip height on every (re)subscription and on every new block. */
	onNewBlock(cb: (height: number) => void): void;
	onStatus(cb: (s: ConnectionStatus) => void): void;
}

export const DEFAULT_SERVER = 'wss://electrum1.groestlcoin.org:50004';
