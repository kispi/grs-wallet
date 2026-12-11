/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { acceptPrecacheResponse, cacheName, cachesToDelete, planRequest, previousVersion, SHELL_PATH } from '../lib/pwa.js';

declare const self: ServiceWorkerGlobalScope;

const CACHE = cacheName(version);
// Remembers which build was active before this one, so its cache can be kept one more round.
const STATE_CACHE = 'grs-sw-state';
const STATE_KEY = '/current-version';

// Only what the build emitted (hashed bundles) and static/ files are precached.
// The manifest paths carry no leading slash; request pathnames do.
const absolute = (path: string) => (path.startsWith('/') ? path : `/${path}`);
const PRECACHE = [
	...new Set([...immutable, ...assets, ...prerendered].map((f) => absolute(f.path)))
];
const PRECACHED = new Set([...PRECACHE, SHELL_PATH]);

async function fetchChecked(path: string, as = path): Promise<Response> {
	// Bypass the HTTP cache so a half-deployed bucket is never stored from a stale copy.
	const res = await fetch(path, { cache: 'reload' });
	const ok = acceptPrecacheResponse({
		path: as,
		ok: res.ok,
		redirected: res.redirected,
		contentType: res.headers.get('content-type')
	});
	if (!ok) throw new Error(`precache rejected ${path}`);
	return res;
}

async function fetchShell(): Promise<Response> {
	// Hosts serve the shell at /200.html; `vite preview` only serves it at `/`.
	const res = await fetchChecked(SHELL_PATH).catch(() => fetchChecked('/', SHELL_PATH));
	// Rebuild so a redirected response is never stored.
	return new Response(await res.blob(), { headers: res.headers });
}

self.addEventListener('install', (event) => {
	// No skipWaiting() here: a new version waits until a page tells it to activate (see pwaUpdate.svelte.ts).
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE);
			await Promise.all(PRECACHE.map(async (path) => cache.put(path, await fetchChecked(path))));
			await cache.put(SHELL_PATH, await fetchShell());
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const state = await caches.open(STATE_CACHE);
			const recorded = await (await state.match(STATE_KEY))?.text();
			const previous = previousVersion(recorded ?? null, version);
			for (const name of cachesToDelete(await caches.keys(), version, previous)) await caches.delete(name);
			await state.put(STATE_KEY, new Response(version));
		})()
	);
});

self.addEventListener('message', (event) => {
	// Sent by the page: right after launch while nothing was touched yet, or when the person presses Reload.
	if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
	// The page asks which build a waiting worker carries, to name it in the update banner.
	if (event.data?.type === 'GET_VERSION') event.ports[0]?.postMessage(version);
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	const plan = planRequest(req, self.location.origin, PRECACHED);
	if (plan === 'network') return;

	event.respondWith(
		(async () => {
			const pathname = new URL(req.url).pathname;
			const current = await (await caches.open(CACHE)).match(pathname);
			if (plan === 'precache' && current) return current;
			if (req.mode === 'navigate') return (await (await caches.open(CACHE)).match(SHELL_PATH)) ?? fetch(req);
			// An old tab may still ask for a hashed chunk that only the previous build's cache holds.
			if (pathname.startsWith('/_app/immutable/')) return (await caches.match(pathname)) ?? fetch(req);
			return fetch(req);
		})()
	);
});
