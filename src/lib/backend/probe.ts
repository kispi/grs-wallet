import { createElectrumBackend } from './electrum.js';
import type { ChainBackend } from './types.js';

export const PROBE_TIMEOUT_MS = 5_000;

/**
 * Whether a server answers the `server.version` handshake within the time limit.
 * Uses a throwaway connection that is closed on every path, so a probe never lingers.
 */
export async function probeServer(
	url: string,
	create: (url: string) => ChainBackend = createElectrumBackend,
	timeoutMs: number = PROBE_TIMEOUT_MS
): Promise<boolean> {
	let backend: ChainBackend | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		backend = create(url);
		const connected = backend.connect().then(() => true);
		const timedOut = new Promise<boolean>((resolve) => {
			timer = setTimeout(() => resolve(false), timeoutMs);
		});
		return await Promise.race([connected, timedOut]);
	} catch {
		return false;
	} finally {
		clearTimeout(timer);
		backend?.close();
	}
}
