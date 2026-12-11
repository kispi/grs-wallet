import { expect, test } from 'vitest';
import {
	assertTagMatchesVersion,
	createDownloader,
	judgeRelease,
	newestTag,
	parseDeclaration,
	TotalCapError,
	VerifyError
} from './release-checks.mjs';

const HASH = 'a'.repeat(64);
const COMMIT = 'b'.repeat(40);
const decl = (over = {}) => Buffer.from(JSON.stringify({ commit: COMMIT, tag: 'v1.2.3', files: { 'a.js': HASH }, ...over }));

test('tag must be v + package.json version', () => {
	expect(() => assertTagMatchesVersion('v0.1.0', '0.1.0')).not.toThrow();
	expect(() => assertTagMatchesVersion('v0.1.1', '0.1.0')).toThrow(/does not match package.json version 0.1.0/);
	expect(() => assertTagMatchesVersion('0.1.0', '0.1.0')).toThrow(/vMAJOR/);
	expect(() => assertTagMatchesVersion('v0.1.0-rc1', '0.1.0')).toThrow(/vMAJOR/);
});

test('parseDeclaration accepts a well-formed declaration', () => {
	expect(parseDeclaration(decl())).toEqual({ commit: COMMIT, tag: 'v1.2.3', files: { 'a.js': HASH } });
});

test('parseDeclaration rejects bad commit, tag, paths, hashes and sizes', () => {
	const bad = (over, message) => expect(() => parseDeclaration(decl(over))).toThrow(message);
	bad({ commit: 'abc123' }, /commit/);
	bad({ commit: 'B'.repeat(40) }, /commit/);
	bad({ tag: 'latest' }, /tag/);
	bad({ files: { '../etc/passwd': HASH } }, /unsafe file path/);
	bad({ files: { 'a/../b.js': HASH } }, /unsafe file path/);
	bad({ files: { '/abs.js': HASH } }, /unsafe file path/);
	bad({ files: { 'a b.js': HASH } }, /unsafe file path/);
	bad({ files: { 'a.js': 'xyz' } }, /bad hash/);
	bad({ files: {} }, /expected 1\.\.2000 files/);
	bad({ files: [] }, /not an object/);
	bad({ files: Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`f${i}.js`, HASH])) }, /expected 1\.\.2000 files/);
	expect(() => parseDeclaration(Buffer.from('not json'))).toThrow(VerifyError);
});

test('newestTag orders by semver, not text', () => {
	expect(newestTag(['v0.9.0', 'v0.10.0', 'v0.2.5', 'vnext', 'v0.10.0-rc1'])).toBe('v0.10.0');
	expect(newestTag(['v1.0.0', 'v0.99.99'])).toBe('v1.0.0');
	expect(newestTag([])).toBeNull();
});

// A fake fetch serving bodies in 10-byte chunks; records whether a stream was cancelled early.
function fakeFetch(routes) {
	const state = { pulled: 0 };
	const fn = async (url) => {
		const route = routes[new URL(url).pathname];
		if (!route) return new Response('missing', { status: 404 });
		if (route.status) return new Response(null, { status: route.status, headers: route.headers });
		let offset = 0;
		const data = Buffer.from(route.body);
		const body = new ReadableStream({
			pull(controller) {
				if (offset >= data.length) return controller.close();
				state.pulled += 10;
				controller.enqueue(data.subarray(offset, offset + 10));
				offset += 10;
			}
		});
		return new Response(body, { status: 200 });
	};
	return { fn, state };
}
const ORIGIN = 'https://site.test';
const limits = { manifestBytes: 100, fileBytes: 50, totalBytes: 120, files: 10, redirects: 2, requestMs: 1000 };

test('downloads a body within the caps and counts the total', async () => {
	const { fn } = fakeFetch({ '/a': { body: 'x'.repeat(30) } });
	const d = createDownloader({ origin: ORIGIN, fetchFn: fn, limits });
	const res = await d.download(`${ORIGIN}/a`);
	expect(res.body.length).toBe(30);
	expect(d.total).toBe(30);
});

test('a file over the per-file cap is aborted while streaming, not read in full', async () => {
	const { fn, state } = fakeFetch({ '/big': { body: 'x'.repeat(100_000) } });
	const d = createDownloader({ origin: ORIGIN, fetchFn: fn, limits });
	await expect(d.download(`${ORIGIN}/big`)).rejects.toThrow(/larger than the 50 byte limit/);
	expect(state.pulled).toBeLessThan(1000);
});

test('exceeding the total cap throws TotalCapError, which is not a per-file error', async () => {
	const { fn } = fakeFetch({ '/a': { body: 'x'.repeat(50) }, '/b': { body: 'x'.repeat(50) }, '/c': { body: 'x'.repeat(50) } });
	const d = createDownloader({ origin: ORIGIN, fetchFn: fn, limits });
	await d.download(`${ORIGIN}/a`);
	await d.download(`${ORIGIN}/b`);
	await expect(d.download(`${ORIGIN}/c`)).rejects.toBeInstanceOf(TotalCapError);
});

test('same-origin redirects are followed a few times, cross-origin ones refused', async () => {
	const { fn } = fakeFetch({
		'/r1': { status: 302, headers: { location: '/r2' } },
		'/r2': { status: 302, headers: { location: '/ok' } },
		'/ok': { body: 'fine' },
		'/evil': { status: 302, headers: { location: 'https://evil.test/x' } },
		'/loop1': { status: 302, headers: { location: '/loop2' } },
		'/loop2': { status: 302, headers: { location: '/loop3' } },
		'/loop3': { status: 302, headers: { location: '/loop1' } }
	});
	const d = createDownloader({ origin: ORIGIN, fetchFn: fn, limits });
	expect((await d.download(`${ORIGIN}/r1`)).body.toString()).toBe('fine');
	await expect(d.download(`${ORIGIN}/evil`)).rejects.toThrow(/another origin/);
	await expect(d.download(`${ORIGIN}/loop1`)).rejects.toThrow(/too many redirects/);
});

test('a request that never answers times out', async () => {
	const hang = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
	const d = createDownloader({ origin: ORIGIN, fetchFn: hang, limits: { ...limits, requestMs: 20 } });
	await expect(d.download(`${ORIGIN}/slow`)).rejects.toThrow(/timed out/);
});

test('HTTP error statuses are returned for the caller to judge', async () => {
	const { fn } = fakeFetch({});
	const d = createDownloader({ origin: ORIGIN, fetchFn: fn, limits });
	expect((await d.download(`${ORIGIN}/nope`)).status).toBe(404);
});

const judge = (over) => judgeRelease({ declaredTag: 'v1.2.0', tagsAtCommit: ['v1.2.0'], allTags: ['v1.0.0', 'v1.1.0', 'v1.2.0'], onMain: true, ...over });

test('judgeRelease: the declared tag is the newest tag of the commit: ok', () => {
	expect(judge({})).toEqual({ errors: [], warnings: [] });
});

test('judgeRelease: a forged higher tag on an old commit fails', () => {
	const r = judge({ declaredTag: 'v9.9.9', tagsAtCommit: ['v1.0.0'] });
	expect(r.errors).toHaveLength(1);
	expect(r.errors[0].message).toMatch(/does not match the commit.*v1\.0\.0/);
	expect(r.errors[0].override).toBeUndefined();
});

test('judgeRelease: an older genuine release is a rollback unless allowed', () => {
	const r = judge({ declaredTag: 'v1.0.0', tagsAtCommit: ['v1.0.0'] });
	expect(r.errors).toHaveLength(1);
	expect(r.errors[0].message).toMatch(/rollback/);
	expect(r.errors[0].override).toBe('--allow-older');
});

test('judgeRelease: a forged tag naming the newest release on an old commit still fails', () => {
	const r = judge({ declaredTag: 'v1.2.0', tagsAtCommit: ['v1.0.0'] });
	expect(r.errors[0].message).toMatch(/does not match the commit/);
});

test('judgeRelease: an untagged commit on main fails when the clone has tags', () => {
	const r = judge({ tagsAtCommit: [] });
	expect(r.errors).toHaveLength(1);
	expect(r.errors[0].override).toBe('--allow-unreleased');
	expect(r.errors[0].message).toMatch(/on origin\/main but has no release tag/);
});

test('judgeRelease: a commit off main with no tag fails', () => {
	const r = judge({ tagsAtCommit: [], onMain: false, allTags: [] });
	expect(r.errors[0].override).toBe('--allow-unreleased');
});

test('judgeRelease: a clone with no tags only warns for a commit on main', () => {
	const r = judge({ tagsAtCommit: [], allTags: [] });
	expect(r.errors).toEqual([]);
	expect(r.warnings[0]).toMatch(/no v\* release tags/);
});

test('judgeRelease: tagged but not on main warns', () => {
	expect(judge({ onMain: false })).toEqual({ errors: [], warnings: ['the commit is not on origin/main.'] });
});

test('judgeRelease: with several tags on the commit the highest must be the newest', () => {
	const ok = judge({ declaredTag: 'v1.1.0', tagsAtCommit: ['v1.1.0', 'v1.2.0'] });
	expect(ok.errors).toEqual([]);
});
