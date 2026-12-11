/// <reference lib="webworker" />
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { cacheName, isStaleCache, planRequest, SHELL_PATH } from '../lib/pwa.js';

declare const self: ServiceWorkerGlobalScope;

const CACHE = cacheName(version);
// Only what the build emitted (hashed bundles) and static/ files are precached.
// adapter-static's SPA fallback is the app shell for every route.
// The manifest paths carry no leading slash; request pathnames do.
const absolute = (path: string) => (path.startsWith('/') ? path : `/${path}`);
const PRECACHE = [
	...new Set([
		...immutable.map((f) => absolute(f.path)),
		...assets.map((f) => absolute(f.path)),
		...prerendered.map((f) => absolute(f.path))
	])
];
const PRECACHED = new Set(PRECACHE);

self.addEventListener('install', (event) => {
	// No skipWaiting() here: a new version waits so it cannot swap code under an open payment.
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE);
			await cache.addAll(PRECACHE);
			// Hosts serve the shell at /200.html; `vite preview` only serves it at `/`.
			let shell = await fetch(SHELL_PATH);
			if (!shell.ok) shell = await fetch('/');
			if (!shell.ok) throw new Error('app shell unavailable');
			await cache.put(SHELL_PATH, shell);
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys()) if (isStaleCache(name, version)) await caches.delete(name);
			await self.clients.claim();
		})()
	);
});

self.addEventListener('message', (event) => {
	// Sent by the page when it is being left or reloaded, never on its own.
	if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	const plan = planRequest(req, self.location.origin, PRECACHED);
	if (plan === 'network') return;

	event.respondWith(
		(async () => {
			const cache = await caches.open(CACHE);
			if (plan === 'precache') {
				const hit = await cache.match(new URL(req.url).pathname);
				if (hit) return hit;
			}
			// Navigations (and a precached path missing from the cache) open the app shell.
			if (req.mode === 'navigate') return (await cache.match(SHELL_PATH)) ?? fetch(req);
			return fetch(req);
		})()
	);
});
