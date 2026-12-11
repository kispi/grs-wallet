import { expect, test } from 'vitest';
import {
	acceptPrecacheResponse,
	cacheName,
	cachesToDelete,
	isStaleCache,
	isUpdateReady,
	nextUpdateState,
	planRequest,
	previousVersion,
	shortCommit,
	shouldReloadNow
} from '#lib/pwa.js';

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

const entry = (over: Partial<Parameters<typeof acceptPrecacheResponse>[0]>) => ({
	path: '/_app/immutable/a.js',
	ok: true,
	redirected: false,
	contentType: 'text/javascript',
	...over
});

test('precache rejects failures, redirects and HTML served under non-HTML paths', () => {
	expect(acceptPrecacheResponse(entry({}))).toBe(true);
	expect(acceptPrecacheResponse(entry({ ok: false }))).toBe(false);
	expect(acceptPrecacheResponse(entry({ redirected: true }))).toBe(false);
	expect(acceptPrecacheResponse(entry({ contentType: 'text/html; charset=utf-8' }))).toBe(false);
	expect(acceptPrecacheResponse(entry({ path: '/icon.svg', contentType: null }))).toBe(true);
});

test('the shell must be HTML and may have been redirected (it is rebuilt before storing)', () => {
	const shell = { path: '/200.html', ok: true, redirected: true, contentType: 'text/html' };
	expect(acceptPrecacheResponse(shell)).toBe(true);
	expect(acceptPrecacheResponse({ ...shell, contentType: 'application/json' })).toBe(false);
	expect(acceptPrecacheResponse({ ...shell, ok: false })).toBe(false);
});

test('activation keeps the current and the previous cache and nothing else of ours', () => {
	const names = ['grs-wallet-a', 'grs-wallet-b', 'grs-wallet-c', 'other-app', 'grs-sw-state'];
	expect(cachesToDelete(names, 'c', 'b')).toEqual(['grs-wallet-a']);
	expect(cachesToDelete(names, 'c', null)).toEqual(['grs-wallet-a', 'grs-wallet-b']);
});

test('previous version is the recorded one unless it is the same build', () => {
	expect(previousVersion('b', 'c')).toBe('b');
	expect(previousVersion('c', 'c')).toBeNull();
	expect(previousVersion(null, 'c')).toBeNull();
});

test('update flow: reload is explicit and a foreign controller change never reloads', () => {
	expect(nextUpdateState('idle', 'installed')).toBe('ready');
	expect(nextUpdateState('idle', 'reload')).toBe('idle');
	expect(nextUpdateState('ready', 'reload')).toBe('reloading');
	expect(nextUpdateState('idle', 'controllerchange')).toBe('ready');
	expect(nextUpdateState('ready', 'controllerchange')).toBe('ready');
	expect(nextUpdateState('reloading', 'controllerchange')).toBe('reloading');
	expect(shouldReloadNow('reloading', 'controllerchange')).toBe(true);
	expect(shouldReloadNow('ready', 'controllerchange')).toBe(false);
	expect(shouldReloadNow('idle', 'controllerchange')).toBe(false);
});

test('shortCommit shows seven characters of a commit version, keeping the dirty marker', () => {
	const sha = '0123456789abcdef0123456789abcdef01234567';
	expect(shortCommit(sha)).toBe('0123456');
	expect(shortCommit(`${sha}-dirty`)).toBe('0123456-dirty');
	expect(shortCommit('1700000000')).toBe('');
	expect(shortCommit(null)).toBe('');
});
