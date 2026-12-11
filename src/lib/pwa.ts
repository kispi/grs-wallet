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

/**
 * Whether a fetched precache entry may be stored. A host that maps missing files to the HTML
 * shell (or a redirect) would otherwise poison the cache with HTML under a .js or .css path.
 */
export function acceptPrecacheResponse(entry: {
	path: string;
	ok: boolean;
	redirected: boolean;
	contentType: string | null;
}): boolean {
	if (!entry.ok) return false;
	const isHtml = (entry.contentType ?? '').toLowerCase().includes('text/html');
	if (entry.path === SHELL_PATH) return isHtml;
	if (entry.redirected) return false;
	return entry.path.endsWith('.html') || !isHtml;
}

/**
 * Caches to delete on activation: every cache of this app except the current build and the
 * immediately previous one (an old tab that is still open keeps resolving its lazy chunks).
 */
export function cachesToDelete(names: readonly string[], current: string, previous: string | null): string[] {
	const keep = new Set([cacheName(current), ...(previous ? [cacheName(previous)] : [])]);
	return names.filter((n) => n.startsWith(CACHE_PREFIX) && !keep.has(n));
}

/** The version that becomes "previous" when `current` activates over `recordedCurrent`. */
export function previousVersion(recordedCurrent: string | null, current: string): string | null {
	return recordedCurrent && recordedCurrent !== current ? recordedCurrent : null;
}

export type UpdateState = 'idle' | 'ready' | 'reloading';
export type UpdateEvent = 'installed' | 'reload' | 'controllerchange';

/**
 * Page-side update flow. The new worker never takes over by itself: `reload` is an explicit
 * press. A controller change the person did not ask for (another tab activated it) only
 * shows the same notice; it never reloads this page.
 */
export function nextUpdateState(state: UpdateState, event: UpdateEvent): UpdateState {
	switch (event) {
		case 'installed':
			return state === 'idle' ? 'ready' : state;
		case 'reload':
			return state === 'ready' ? 'reloading' : state;
		case 'controllerchange':
			return state === 'reloading' ? 'reloading' : 'ready';
	}
}

/** Reload only after our own SKIP_WAITING took effect. */
export function shouldReloadNow(state: UpdateState, event: UpdateEvent): boolean {
	return state === 'reloading' && event === 'controllerchange';
}

/** First seven characters of a build version that is a commit SHA (`-dirty` kept); empty for anything else. */
export function shortCommit(version: unknown): string {
	const match = typeof version === 'string' ? /^([0-9a-f]{7})[0-9a-f]{33}(-dirty)?$/.exec(version) : null;
	return match ? match[1] + (match[2] ?? '') : '';
}
