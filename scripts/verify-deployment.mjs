// Checks that a deployed site is what the public source builds to.
// Usage: node scripts/verify-deployment.mjs [origin=https://grs.gravex.app] [--allow-unreleased]
//
// 1. Reads <origin>/release.json. From it we trust ONLY the commit id and the list of files; both are
//    validated, and the commit must already exist in this repository (after a `git fetch`).
// 2. Builds that commit in a temporary git worktree (`npm ci && npm run build`).
// 3. Compares the local build with the declaration, then downloads every declared file from the site
//    and compares its hash with the declaration, and checks that `/` and `/200.html` are the same bytes.
// Exit code 0 only if everything matches. The temporary worktree is removed on every exit path.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, diffManifests, sha256Hex } from './release-manifest.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const MAX_FILES = 2000;
const MAX_REDIRECTS = 3;

class VerifyError extends Error {}

/** Removes the temporary worktree; safe to call twice. Also runs from the signal handler. */
let cleanup = () => {};

const args = process.argv.slice(2);
const allowUnreleased = args.includes('--allow-unreleased');
const origin = new URL(args.find((a) => !a.startsWith('--')) ?? 'https://grs.gravex.app').origin;

const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitOk = (...a) => {
	try {
		git(...a);
		return true;
	} catch {
		return false;
	}
};

/** GET with a size cap. Redirects are followed only within the same origin, a few times at most. */
async function download(url, maxBytes) {
	let current = new URL(url);
	for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
		const res = await fetch(current, { redirect: 'manual', cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
		if (res.status >= 300 && res.status < 400) {
			const next = new URL(res.headers.get('location') ?? '', current);
			if (next.origin !== origin) throw new VerifyError(`${current.pathname} redirects to another origin (${next.origin}); refusing to follow`);
			current = next;
			continue;
		}
		if (!res.ok) throw new VerifyError(`${current.pathname}: HTTP ${res.status}`);
		const declared = Number(res.headers.get('content-length') ?? 0);
		if (declared > maxBytes) throw new VerifyError(`${current.pathname}: larger than the ${maxBytes} byte limit`);
		const chunks = [];
		let size = 0;
		for await (const chunk of res.body) {
			size += chunk.length;
			if (size > maxBytes) throw new VerifyError(`${current.pathname}: larger than the ${maxBytes} byte limit`);
			chunks.push(chunk);
		}
		return Buffer.concat(chunks);
	}
	throw new VerifyError(`${url}: too many redirects`);
}

function parseDeclaration(buffer) {
	let json;
	try {
		json = JSON.parse(buffer.toString('utf8'));
	} catch {
		throw new VerifyError('release.json is not valid JSON');
	}
	if (typeof json?.commit !== 'string' || !/^[0-9a-f]{40}$/.test(json.commit)) throw new VerifyError('release.json: "commit" is not a full commit SHA');
	if (typeof json.tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(json.tag)) throw new VerifyError('release.json: "tag" is not of the form vMAJOR.MINOR.PATCH');
	const files = json.files;
	if (typeof files !== 'object' || files === null || Array.isArray(files)) throw new VerifyError('release.json: "files" is not an object');
	const paths = Object.keys(files);
	if (paths.length === 0 || paths.length > MAX_FILES) throw new VerifyError(`release.json: expected 1..${MAX_FILES} files, got ${paths.length}`);
	for (const path of paths) {
		const safe = /^[A-Za-z0-9._~@-]+(\/[A-Za-z0-9._~@-]+)*$/.test(path) && !path.split('/').some((s) => s === '.' || s === '..');
		if (!safe) throw new VerifyError(`release.json: unsafe file path ${JSON.stringify(path)}`);
		if (typeof files[path] !== 'string' || !/^[0-9a-f]{64}$/.test(files[path])) throw new VerifyError(`release.json: bad hash for ${path}`);
	}
	return { commit: json.commit, tag: json.tag, files };
}

/** Says plainly where the commit stands; refuses commits this repository does not know. */
function checkCommit({ commit, tag }) {
	if (!gitOk('fetch', '--quiet', '--tags', 'origin')) console.warn('warning: `git fetch` failed; judging by what this clone already has.');
	if (!gitOk('cat-file', '-e', `${commit}^{commit}`)) {
		throw new VerifyError(`commit ${commit} is not in this repository (even after fetching). The site declares a build that is not in the public history; refusing to build it.`);
	}
	const onMain = gitOk('merge-base', '--is-ancestor', commit, 'origin/main');
	let tagged = false;
	try {
		tagged = git('rev-parse', `refs/tags/${tag}^{commit}`) === commit;
	} catch {
		/* tag unknown locally */
	}
	console.log(`commit ${commit} (declared tag ${tag})`);
	console.log(`  on origin/main: ${onMain ? 'yes' : 'NO'}`);
	console.log(`  ${tag} tag points at it: ${tagged ? 'yes' : 'NO'}`);
	if (!onMain && !tagged) {
		const message = 'the commit is neither on origin/main nor a tagged release of this repository';
		if (!allowUnreleased) throw new VerifyError(`${message}; refusing (use --allow-unreleased to build it anyway).`);
		console.warn(`warning: ${message}.`);
	} else if (!tagged) {
		console.warn(`warning: ${tag} is not a tag of this repository that points at the commit.`);
	} else if (!onMain) {
		console.warn('warning: the commit is not on origin/main.');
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
	console.log('building the commit (npm ci && npm run build)...');
	run('npm', 'ci');
	run('npm', 'run', 'build');
	return { manifest: buildManifest(join(tree, 'build'), { commit, tag: '' }), nodeNote };
}

function list(title, items) {
	if (items.length === 0) return;
	console.error(`${title}:`);
	for (const item of items) console.error(`  ${item}`);
}

async function main() {
	console.log(`verifying ${origin}`);
	const declaration = parseDeclaration(await download(`${origin}/release.json`, MAX_MANIFEST_BYTES));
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

		// Every declared file, as the site actually serves it right now.
		const served = {};
		const bad = [];
		const unreachable = [];
		let total = 0;
		for (const path of Object.keys(declaration.files)) {
			try {
				const body = await download(`${origin}/${path.split('/').map(encodeURIComponent).join('/')}`, MAX_FILE_BYTES);
				total += body.length;
				if (total > MAX_TOTAL_BYTES) throw new VerifyError('total download limit exceeded');
				served[path] = body;
				if (sha256Hex(body) !== declaration.files[path]) bad.push(path);
			} catch (error) {
				unreachable.push(`${path} (${error.message})`);
			}
		}
		if (bad.length || unreachable.length) {
			problems += bad.length + unreachable.length;
			console.error('\nFAIL: the site does not serve what it declares.');
			list('served bytes differ from the declared hash', bad);
			list('could not be downloaded', unreachable);
		} else {
			console.log(`ok: all ${Object.keys(declaration.files).length} declared files are served with the declared hashes`);
		}

		// The page people load at `/` is the same file as the SPA fallback.
		try {
			const root = await download(`${origin}/`, MAX_FILE_BYTES);
			const fallback = served['200.html'] ?? (await download(`${origin}/200.html`, MAX_FILE_BYTES));
			if (sha256Hex(root) === sha256Hex(fallback)) console.log('ok: "/" and "/200.html" are the same bytes');
			else {
				problems++;
				console.error('\nFAIL: "/" and "/200.html" are different files.');
			}
		} catch (error) {
			problems++;
			console.error(`\nFAIL: could not compare "/" with "/200.html": ${error.message}`);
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
