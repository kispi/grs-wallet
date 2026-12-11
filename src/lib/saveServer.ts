import { validateServerUrl } from './serverUrl.js';

export type SaveServerResult = 'saved' | 'invalid' | 'unreachable' | 'cancelled';

export interface SaveServerDeps {
	probe(url: string): Promise<boolean>;
	/** Stores the address and reconnects. Only called while `alive()` is still true. */
	apply(url: string): void;
	/** False once the screen that asked has gone away. */
	alive(): boolean;
}

/** Checks the address, proves the server answers, then applies it, unless the caller went away meanwhile. */
export async function saveServer(text: string, deps: SaveServerDeps): Promise<SaveServerResult> {
	const url = validateServerUrl(text);
	if (!url) return 'invalid';
	const ok = await deps.probe(url);
	if (!deps.alive()) return 'cancelled';
	if (!ok) return 'unreachable';
	deps.apply(url);
	return 'saved';
}
