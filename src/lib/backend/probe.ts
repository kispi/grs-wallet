import type { Chain } from '../chains.js';
import { createElectrumBackend } from './electrum.js';
import type { ChainBackend } from './types.js';

export const PROBE_TIMEOUT_MS = 5_000;

export type ProbeResult = 'ok' | 'unreachable' | 'wrongNetwork';

/**
 * Whether a server answers the handshake within the time limit and serves the mainnet of `chain` (its block 0 must be
 * the known genesis). Uses a throwaway connection that is closed on every path, so a probe never lingers.
 */
export async function probeServer(
	chain: Chain,
	url: string,
	create: (chain: Chain, url: string) => ChainBackend = createElectrumBackend,
	timeoutMs: number = PROBE_TIMEOUT_MS
): Promise<ProbeResult> {
	let backend: ChainBackend | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const b = (backend = create(chain, url));
		const check = b
			.connect()
			.then(() => b.getBlockHash(0))
			.then((hash): ProbeResult => (hash === chain.genesisHash ? 'ok' : 'wrongNetwork'));
		const timedOut = new Promise<ProbeResult>((resolve) => {
			timer = setTimeout(() => resolve('unreachable'), timeoutMs);
		});
		return await Promise.race([check, timedOut]);
	} catch {
		return 'unreachable';
	} finally {
		clearTimeout(timer);
		backend?.close();
	}
}
