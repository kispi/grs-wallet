import { validateServerUrl } from './serverUrl.js';

export type SaveServerResult = 'saved' | 'invalid' | 'unreachable' | 'wrongNetwork' | 'cancelled';

export interface SaveServerDeps {
	probe(url: string): Promise<'ok' | 'unreachable' | 'wrongNetwork'>;
	/** Stores the address and reconnects. Only called while `alive()` is still true. */
	apply(url: string): void;
	/** False once the screen that asked has gone away. */
	alive(): boolean;
}

/** Checks the address, proves the server answers, then applies it, unless the caller went away meanwhile. */
export async function saveServer(text: string, deps: SaveServerDeps): Promise<SaveServerResult> {
	const url = validateServerUrl(text);
	if (!url) return 'invalid';
	const probed = await deps.probe(url);
	if (!deps.alive()) return 'cancelled';
	if (probed !== 'ok') return probed;
	deps.apply(url);
	return 'saved';
}
