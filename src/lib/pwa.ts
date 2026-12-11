// Pure decisions for the PWA shell, shared by the service worker and the page so they can be unit tested.

export const CACHE_PREFIX = 'grs-wallet-';
export const SHELL_PATH = '/200.html';

/** Paths that must always come from the network, even if a cache could answer. */
const NETWORK_ONLY = new Set(['/release.json']);

export type RequestPlan = 'precache' | 'shell' | 'network';

/**
 * How the service worker answers a request.
 * Only same-origin GETs are ever intercepted; everything else (including WebSocket upgrades,
 * which never reach `fetch`, and cross-origin calls) is left to the browser.
 */
export function planRequest(
	req: { method: string; url: string; mode: string },
	origin: string,
	precached: ReadonlySet<string>
): RequestPlan {
	if (req.method !== 'GET') return 'network';
	const url = new URL(req.url);
	if (url.origin !== origin) return 'network';
	if (NETWORK_ONLY.has(url.pathname)) return 'network';
	if (precached.has(url.pathname)) return 'precache';
	if (req.mode === 'navigate') return 'shell';
	return 'network';
}

/** Cache name for one build; any other name starting with the prefix is stale. */
export function cacheName(version: string): string {
	return `${CACHE_PREFIX}${version}`;
}

export function isStaleCache(name: string, version: string): boolean {
	return name.startsWith(CACHE_PREFIX) && name !== cacheName(version);
}

/**
 * A new worker is an update (not the first install) only when the page is already controlled.
 * First installs must stay silent: there is nothing to reload into.
 */
export function isUpdateReady(workerState: string, hasController: boolean): boolean {
	return workerState === 'installed' && hasController;
}
