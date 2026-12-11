// Writes the release artifacts for the commit that is checked out and was just built (`npm run build`):
//   build/release.json              commit, tag and the SHA-256 of every file in build/
//   dist/grs-wallet-<tag>.html      single-file build (every script and style inline, opens from disk)
//   dist/SHA256SUMS                 checksum of that file (`sha256sum -c SHA256SUMS`)
// Usage: node scripts/make-release.mjs [tag]   (default: the v* tag on HEAD, or GRS_RELEASE_TAG)
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertTagMatchesVersion } from './release-checks.mjs';
import { buildManifest, sha256Hex } from './release-manifest.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const fail = (message) => {
	console.error(`error: ${message}`);
	process.exit(1);
};

const commit = git('rev-parse', 'HEAD');
if (git('status', '--porcelain') !== '') fail('the working tree is not clean; a release is made from a committed state only.');

let tag = process.argv[2] ?? process.env.GRS_RELEASE_TAG;
if (!tag) {
	try {
		tag = git('describe', '--exact-match', '--tags', '--match', 'v*', 'HEAD');
	} catch {
		fail('HEAD has no v* tag; pass the tag as an argument or set GRS_RELEASE_TAG.');
	}
}
try {
	assertTagMatchesVersion(tag, JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version);
} catch (error) {
	fail(error.message);
}

const build = join(root, 'build');
let builtVersion;
try {
	builtVersion = JSON.parse(readFileSync(join(build, '_app/version.json'), 'utf8')).version;
} catch {
	fail('build/ is missing; run `npm run build` first.');
}
if (builtVersion !== commit) fail(`build/ is from "${builtVersion}", not from HEAD ${commit}; rebuild.`);

writeFileSync(join(build, 'release.json'), `${JSON.stringify(buildManifest(build, { commit, tag }), null, 2)}\n`);
console.log(`wrote build/release.json for ${tag} (${commit.slice(0, 7)})`);

// Single-file build into build-inline/, pinned to the same commit.
rmSync(join(root, 'build-inline'), { recursive: true, force: true });
execFileSync('npx', ['vite', 'build'], {
	cwd: root,
	stdio: 'inherit',
	env: { ...process.env, BUNDLE: 'inline', GRS_BUILD_COMMIT: commit }
});

const dist = join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
const name = `grs-wallet-${tag}.html`;
copyFileSync(join(root, 'build-inline/index.html'), join(dist, name));
writeFileSync(join(dist, 'SHA256SUMS'), `${sha256Hex(readFileSync(join(dist, name)))}  ${name}\n`);
console.log(`wrote dist/${name} and dist/SHA256SUMS`);
