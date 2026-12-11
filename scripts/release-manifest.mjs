// Release manifest: the SHA-256 of every file in a build directory. Shared by make-release (writes it),
// verify-deployment (compares it) and the tests. Pure Node, no dependencies.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The manifest cannot list itself. */
export const MANIFEST_FILE = 'release.json';

function* walk(root, rel = '') {
	for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
		const path = rel ? `${rel}/${entry.name}` : entry.name;
		if (entry.isDirectory()) yield* walk(root, path);
		else if (entry.isFile()) yield path;
		else throw new Error(`${path}: not a regular file or directory (symlink or special file); a release holds plain files only`);
	}
}

export const sha256Hex = (data) => createHash('sha256').update(data).digest('hex');

/** Path (sorted, `/`-separated, relative to `dir`) to SHA-256 hex, release.json excluded. */
export function buildManifest(dir, meta) {
	const paths = [...walk(dir)].filter((p) => p !== MANIFEST_FILE).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
	const files = {};
	for (const path of paths) files[path] = sha256Hex(readFileSync(join(dir, path)));
	return { commit: meta.commit, tag: meta.tag, files };
}

/** What differs between an expected and an actual manifest (only the file lists are compared). */
export function diffManifests(expected, actual) {
	const a = expected.files;
	const b = actual.files;
	return {
		missing: Object.keys(a).filter((p) => !Object.hasOwn(b, p)).sort(),
		extra: Object.keys(b).filter((p) => !Object.hasOwn(a, p)).sort(),
		changed: Object.keys(a).filter((p) => Object.hasOwn(b, p) && a[p] !== b[p]).sort()
	};
}
