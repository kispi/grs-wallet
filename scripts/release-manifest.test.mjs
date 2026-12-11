import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { buildManifest, diffManifests } from './release-manifest.mjs';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const META = { commit: 'a'.repeat(40), tag: 'v1.2.3' };

let dir;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'manifest-test-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('hashes every file, with sorted keys and nested paths', () => {
	const files = { 'z.txt': randomBytes(20), 'a.txt': 'hello', '_app/immutable/chunk.js': randomBytes(300) };
	for (const [name, data] of Object.entries(files)) {
		mkdirSync(join(dir, name, '..'), { recursive: true });
		writeFileSync(join(dir, name), data);
	}
	const manifest = buildManifest(dir, META);
	expect(manifest.commit).toBe(META.commit);
	expect(manifest.tag).toBe(META.tag);
	expect(Object.keys(manifest.files)).toEqual(['_app/immutable/chunk.js', 'a.txt', 'z.txt']);
	for (const [name, data] of Object.entries(files)) expect(manifest.files[name]).toBe(sha256(data));
});

test('release.json describes the build and is never part of it', () => {
	writeFileSync(join(dir, 'a.txt'), 'x');
	writeFileSync(join(dir, 'release.json'), '{"old":true}');
	expect(Object.keys(buildManifest(dir, META).files)).toEqual(['a.txt']);
});

test('diffManifests reports missing, extra and changed files', () => {
	const expected = { files: { a: '1', b: '2', c: '3' } };
	const actual = { files: { a: '1', b: 'X', d: '4' } };
	expect(diffManifests(expected, actual)).toEqual({ missing: ['c'], extra: ['d'], changed: ['b'] });
	expect(diffManifests(expected, expected)).toEqual({ missing: [], extra: [], changed: [] });
});

test('diffManifests is not fooled by inherited property names', () => {
	expect(diffManifests({ files: { a: '1' } }, { files: {} })).toEqual({ missing: ['a'], extra: [], changed: [] });
	expect(diffManifests({ files: { toString: '1' } }, { files: {} }).missing).toEqual(['toString']);
});

test('a symlink in the build is an error, not silently skipped', () => {
	writeFileSync(join(dir, 'a.txt'), 'x');
	symlinkSync('a.txt', join(dir, 'link.txt'));
	expect(() => buildManifest(dir, META)).toThrow(/link\.txt.*symlink/);
});
