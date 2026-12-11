import { expect, test } from 'vitest';
import { cacheName, isStaleCache, isUpdateReady, planRequest } from '#lib/pwa.js';

const ORIGIN = 'https://wallet.example';
const precached = new Set(['/', '/200.html', '/_app/immutable/a.js', '/icon.svg']);
const get = (path: string, mode = 'no-cors') => ({ method: 'GET', url: ORIGIN + path, mode });

test('precached same-origin GET is served from the cache', () => {
	expect(planRequest(get('/_app/immutable/a.js'), ORIGIN, precached)).toBe('precache');
	expect(planRequest(get('/icon.svg?x=1'), ORIGIN, precached)).toBe('precache');
});

test('navigations to unknown paths fall back to the app shell', () => {
	expect(planRequest(get('/pay/abc', 'navigate'), ORIGIN, precached)).toBe('shell');
	expect(planRequest(get('/?amount=1', 'navigate'), ORIGIN, precached)).toBe('precache');
});

test('non-precached subresources go to the network', () => {
	expect(planRequest(get('/_app/version.json'), ORIGIN, precached)).toBe('network');
});

test('release.json is never answered from cache, even as a navigation', () => {
	expect(planRequest(get('/release.json'), ORIGIN, new Set(['/release.json']))).toBe('network');
	expect(planRequest(get('/release.json', 'navigate'), ORIGIN, precached)).toBe('network');
});

test('cross-origin and non-GET requests are never intercepted', () => {
	expect(planRequest({ method: 'GET', url: 'https://other.example/_app/immutable/a.js', mode: 'cors' }, ORIGIN, precached)).toBe('network');
	expect(planRequest({ method: 'POST', url: ORIGIN + '/', mode: 'cors' }, ORIGIN, precached)).toBe('network');
});

test('only caches of this app from another version are stale', () => {
	expect(cacheName('abc')).toBe('grs-wallet-abc');
	expect(isStaleCache('grs-wallet-old', 'abc')).toBe(true);
	expect(isStaleCache('grs-wallet-abc', 'abc')).toBe(false);
	expect(isStaleCache('someone-elses', 'abc')).toBe(false);
});

test('update prompt appears only for an installed worker under an existing controller', () => {
	expect(isUpdateReady('installed', true)).toBe(true);
	expect(isUpdateReady('installed', false)).toBe(false);
	expect(isUpdateReady('installing', true)).toBe(false);
	expect(isUpdateReady('activated', true)).toBe(false);
});
