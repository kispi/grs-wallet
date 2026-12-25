// Checks that a deployed site is what the public source builds to.
// Usage: node scripts/verify-deployment.mjs [origin=https://wallet.gravex.app] [--allow-unreleased] [--allow-older]
//
// 1. Reads <origin>/release.json. From it we trust ONLY the commit id and the list of files; both are
//    validated, and the commit must already exist in this repository (after a `git fetch`). The release tags
//    of this clone then judge it: a commit without a release tag, or a release older than the newest v* tag
//    here (a possible rollback), is refused unless --allow-unreleased / --allow-older is given.
// 2. Builds that commit in a temporary git worktree (`npm ci --ignore-scripts && npm run build`).
// 3. Compares the local build with the declaration, then downloads every file the build produces from the
//    site and compares its hash, and probes a few paths (`/`, a random nonexistent path, `/index.html`).
//    Files the site serves that the build does not contain cannot be enumerated and are not checked.
// Exit code 0 only if everything matches. The temporary worktree is removed on every exit path.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDownloader, judgeRelease, LIMITS, parseDeclaration, TotalCapError, VerifyError } from './release-checks.mjs';
import { buildManifest, diffManifests, sha256Hex } from './release-manifest.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const origin = new URL(args.find((a) => !a.startsWith('--')) ?? 'https://wallet.gravex.app').origin;

const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitOk = (...a) => {
	try {
		git(...a);
		return true;
	} catch {
		return false;
	}
};

/** Removes the temporary worktree; safe to call twice. Also runs from the signal handler. */
let cleanup = () => {};

/** Says plainly where the commit stands; refuses commits this repository does not know, and rollbacks. */
function checkCommit({ commit, tag }) {
	if (!gitOk('fetch', '--quiet', '--tags', 'origin')) console.warn('warning: `git fetch` failed; judging by what this clone already has.');
	if (!gitOk('cat-file', '-e', `${commit}^{commit}`)) {
		throw new VerifyError(`commit ${commit} is not in this repository (even after fetching). The site declares a build that is not in the public history; refusing to build it.`);
	}
	const onMain = gitOk('merge-base', '--is-ancestor', commit, 'origin/main');
	const lines = (text) => text.split('\n').filter(Boolean);
	// The declared tag is only a claim; what counts is which tags this clone puts on the commit.
	const tagsAtCommit = lines(git('tag', '--points-at', commit, '--list', 'v*'));
	const allTags = lines(git('tag', '--list', 'v*'));
	console.log(`commit ${commit} (site declares ${tag})`);
	console.log(`  on origin/main: ${onMain ? 'yes' : 'NO'}`);
	console.log(`  release tags of this clone on it: ${tagsAtCommit.length ? tagsAtCommit.join(', ') : 'none'}`);
	const { errors, warnings } = judgeRelease({ declaredTag: tag, tagsAtCommit, allTags, onMain });
	for (const w of warnings) console.warn(`warning: ${w}`);
	for (const { message, override } of errors) {
		const overridden = override && args.includes(override);
		if (!overridden) throw new VerifyError(`${message}${override ? `; refusing (use ${override} to continue anyway)` : '; refusing'}.`);
		console.warn(`WARNING: ${message}.`);
	}
}

function buildLocally(commit, workdir) {
	const tree = join(workdir, 'tree');
	git('worktree', 'add', '--detach', tree, commit);
	const env = { ...process.env };
	delete env.GRS_BUILD_COMMIT;
	delete env.BUNDLE;
	const run = (...cmd) => execFileSync(cmd[0], cmd.slice(1), { cwd: tree, env, stdio: ['ignore', 'inherit', 'inherit'] });
	let nodeNote = '';
	try {
		const pinned = readFileSync(join(tree, '.nvmrc'), 'utf8').trim().replace(/^v/, '');
		if (pinned !== process.versions.node) nodeNote = `Node ${process.versions.node} differs from the pinned ${pinned}; use the pinned version for a byte-exact build.`;
	} catch {
		/* no .nvmrc at this commit */
	}
	if (nodeNote) console.warn(`warning: ${nodeNote}`);
	console.log('building the commit (npm ci --ignore-scripts && npm run build)...');
	// No dependency install scripts run: the build does not need them, and the commit is not yet trusted.
	run('npm', 'ci', '--ignore-scripts');
	run('npm', 'run', 'build');
	return { manifest: buildManifest(join(tree, 'build'), { commit, tag: '' }), nodeNote };
}

function list(title, items) {
	if (items.length === 0) return;
	console.error(`${title}:`);
	for (const item of items) console.error(`  ${item}`);
}

const urlFor = (path) => `${origin}/${path.split('/').map(encodeURIComponent).join('/')}`;

async function main() {
	console.log(`verifying ${origin}`);
	const net = createDownloader({ origin });
	const manifestResponse = await net.download(`${origin}/release.json`, LIMITS.manifestBytes);
	if (manifestResponse.status !== 200) throw new VerifyError(`/release.json: HTTP ${manifestResponse.status}`);
	const declaration = parseDeclaration(manifestResponse.body);
	checkCommit(declaration);

	const workdir = mkdtempSync(join(tmpdir(), 'grs-verify-'));
	cleanup = () => {
		try {
			git('worktree', 'remove', '--force', join(workdir, 'tree'));
		} catch {
			/* it was never added, or is already gone */
		}
		rmSync(workdir, { recursive: true, force: true });
		gitOk('worktree', 'prune');
	};
	let problems = 0;
	try {
		const { manifest, nodeNote } = buildLocally(declaration.commit, workdir);

		// The local build must equal the declaration.
		const diff = diffManifests(declaration, manifest);
		const differs = diff.missing.length + diff.extra.length + diff.changed.length;
		if (differs) {
			problems += differs;
			console.error('\nFAIL: the local build differs from what the site declares.');
			list('declared but not produced by the build', diff.missing);
			list('produced by the build but not declared', diff.extra);
			list('different hash', diff.changed);
			if (nodeNote) console.error(`note: ${nodeNote}`);
		} else {
			console.log(`ok: the local build matches the declaration (${Object.keys(manifest.files).length} files)`);
		}

		// Every file the local build produces, as the site serves it right now. (Hashes are compared with the
		// local build, which is what the declaration was just checked against.)
		const served = {};
		const bad = [];
		const unreachable = [];
		for (const path of Object.keys(manifest.files)) {
			try {
				const res = await net.download(urlFor(path));
				if (res.status !== 200) throw new VerifyError(`HTTP ${res.status}`);
				served[path] = res.body;
				if (sha256Hex(res.body) !== manifest.files[path]) bad.push(path);
			} catch (error) {
				if (error instanceof TotalCapError) throw error; // the run stops; it is not a per-file problem
				unreachable.push(`${path} (${error.message})`);
			}
		}
		if (bad.length || unreachable.length) {
			problems += bad.length + unreachable.length;
			console.error('\nFAIL: the site does not serve what the build produces.');
			list('served bytes differ from the build', bad);
			list('could not be downloaded', unreachable);
		} else {
			console.log(`ok: all ${Object.keys(manifest.files).length} files of the build are served with identical bytes`);
		}

		// Probes. What else the site might serve cannot be listed, but the shell must answer unknown paths.
		const shellHash = manifest.files['200.html'];
		const probe = async (label, path, accept) => {
			try {
				const res = await net.download(urlFor(path));
				const verdict = accept(res, shellHash && sha256Hex(res.body) === shellHash);
				if (verdict) console.log(`ok: ${label}`);
				else {
					problems++;
					console.error(`\nFAIL: ${label}: received HTTP ${res.status} with ${res.body.length} bytes${res.status === 200 ? ' that are not the shell' : ''}.`);
					if (res.status !== 200) console.error('  The distribution must map both 403 and 404 to /200.html with response code 200 (single-page-app fallback).');
				}
			} catch (error) {
				if (error instanceof TotalCapError) throw error;
				problems++;
				console.error(`\nFAIL: ${label}: ${error.message}`);
			}
		};
		const shell = (res, same) => res.status === 200 && same;
		await probe('"/" is the shell (same bytes as 200.html)', '', shell);
		await probe('a random nonexistent path answers with the shell', `grs-probe-${randomBytes(8).toString('hex')}`, shell);
		// If the build has no /index.html, the site must not serve something else there.
		if (!Object.hasOwn(manifest.files, 'index.html')) {
			await probe('"/index.html" is absent (403/404) or the shell', 'index.html', (res, same) => res.status === 404 || res.status === 403 || (res.status === 200 && same));
		}
	} finally {
		cleanup(); // on every path: success, failure, exception
	}

	if (problems) {
		console.error(`\nNOT VERIFIED: ${problems} problem(s).`);
		return 1;
	}
	console.log(`\nVERIFIED: ${origin} serves exactly what commit ${declaration.commit.slice(0, 7)} builds to, as of this moment.`);
	console.log('This proves what the server returned to this check; it cannot prove what any other visitor received.');
	return 0;
}

for (const signal of ['SIGINT', 'SIGTERM']) {
	process.on(signal, () => {
		cleanup();
		process.exit(130);
	});
}

main().then(
	(code) => process.exit(code),
	(error) => {
		console.error(`\nNOT VERIFIED: ${error instanceof VerifyError ? error.message : (error.stack ?? error)}`);
		process.exit(1);
	}
);
