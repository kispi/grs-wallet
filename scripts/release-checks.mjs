// Pure, testable pieces of make-release and verify-deployment: no git, no network of their own.

export class VerifyError extends Error {}
/** The run-wide download budget is spent: the whole run stops, it is not a per-file problem. */
export class TotalCapError extends VerifyError {}

export const LIMITS = {
	manifestBytes: 1024 * 1024,
	fileBytes: 20 * 1024 * 1024,
	totalBytes: 200 * 1024 * 1024,
	files: 2000,
	redirects: 3,
	requestMs: 30_000
};

/** The release tag must be exactly v<package.json version>, so the app's Release link and release.json agree. */
export function assertTagMatchesVersion(tag, version) {
	if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error(`tag "${tag}" is not of the form vMAJOR.MINOR.PATCH`);
	if (tag !== `v${version}`) throw new Error(`tag ${tag} does not match package.json version ${version} (expected v${version}); bump the version or fix the tag`);
}

/** Validates what a site's release.json says. Only `commit` and `files` are ever acted on. */
export function parseDeclaration(buffer, limits = LIMITS) {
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
	if (paths.length === 0 || paths.length > limits.files) throw new VerifyError(`release.json: expected 1..${limits.files} files, got ${paths.length}`);
	for (const path of paths) {
		const safe = /^[A-Za-z0-9._~@-]+(\/[A-Za-z0-9._~@-]+)*$/.test(path) && !path.split('/').some((s) => s === '.' || s === '..');
		if (!safe) throw new VerifyError(`release.json: unsafe file path ${JSON.stringify(path)}`);
		if (typeof files[path] !== 'string' || !/^[0-9a-f]{64}$/.test(files[path])) throw new VerifyError(`release.json: bad hash for ${path}`);
	}
	return { commit: json.commit, tag: json.tag, files };
}

const parseTag = (tag) => tag.slice(1).split('.').map(Number);

/** Newest vMAJOR.MINOR.PATCH tag by semver order, or null. */
export function newestTag(tags) {
	const valid = tags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
	valid.sort((a, b) => {
		const [x, y] = [parseTag(a), parseTag(b)];
		return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
	});
	return valid.at(-1) ?? null;
}

/**
 * Downloader with hard budgets. `fetchFn` is injectable for tests. Redirects are followed only
 * within `origin`. Each request has a timeout; bodies are streamed with a running count and the
 * request is aborted as soon as the per-file or the run-wide cap is exceeded.
 * Resolves to { status, body }; HTTP error statuses are returned, not thrown.
 */
export function createDownloader({ origin, fetchFn = fetch, limits = LIMITS }) {
	let total = 0;
	return {
		get total() {
			return total;
		},
		async download(url, maxBytes = limits.fileBytes) {
			let current = new URL(url);
			for (let hops = 0; hops <= limits.redirects; hops++) {
				const controller = new AbortController();
				let timedOut = false;
				const timer = setTimeout(() => {
					timedOut = true;
					controller.abort();
				}, limits.requestMs);
				try {
					const res = await fetchFn(current, {
						redirect: 'manual',
						cache: 'no-store',
						headers: { 'cache-control': 'no-cache' },
						signal: controller.signal
					});
					if (res.status >= 300 && res.status < 400) {
						const next = new URL(res.headers.get('location') ?? '', current);
						if (next.origin !== origin) throw new VerifyError(`${current.pathname} redirects to another origin (${next.origin}); refusing to follow`);
						current = next;
						await res.body?.cancel?.();
						continue;
					}
					if (Number(res.headers.get('content-length') ?? 0) > maxBytes) throw new VerifyError(`${current.pathname}: larger than the ${maxBytes} byte limit`);
					const chunks = [];
					let size = 0;
					for await (const chunk of res.body ?? []) {
						size += chunk.length;
						total += chunk.length;
						if (size > maxBytes) throw new VerifyError(`${current.pathname}: larger than the ${maxBytes} byte limit`);
						if (total > limits.totalBytes) throw new TotalCapError(`total download limit of ${limits.totalBytes} bytes exceeded`);
						chunks.push(chunk);
					}
					return { status: res.status, body: Buffer.concat(chunks) };
				} catch (error) {
					controller.abort(); // stops a still-streaming body
					if (error instanceof VerifyError) throw error;
					throw new VerifyError(`${current.pathname}: ${timedOut ? 'timed out' : (error?.message ?? error)}`);
				} finally {
					clearTimeout(timer);
				}
			}
			throw new VerifyError(`${url}: too many redirects`);
		}
	};
}

/**
 * Decides whether the release a site declares is acceptable, from facts about the LOCAL clone only.
 * The declared tag is never trusted: it must be one of the tags the clone has on the commit, and the
 * newest of those must be the newest release tag the clone knows, or the site serves an older build.
 *
 * @param {object} f
 * @param {string} f.declaredTag      the `tag` field of the remote release.json (unverified)
 * @param {string[]} f.tagsAtCommit   v* tags in the clone that point at the declared commit
 * @param {string[]} f.allTags        every v* tag in the clone
 * @param {boolean} f.onMain          the commit is an ancestor of origin/main
 * @returns {{ errors: {message: string, override?: string}[], warnings: string[] }}
 */
export function judgeRelease({ declaredTag, tagsAtCommit, allTags, onMain }) {
	const errors = [];
	const warnings = [];
	const own = tagsAtCommit.filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
	const known = allTags.filter((t) => /^v\d+\.\d+\.\d+$/.test(t));
	const newest = newestTag(known);

	if (own.length === 0) {
		const where = onMain ? 'on origin/main but has no release tag' : 'neither on origin/main nor tagged';
		const text = `the commit is ${where} (the declared tag ${declaredTag} is not a tag of it in this clone)`;
		if (!onMain || known.length > 0) errors.push({ message: text, override: '--allow-unreleased' });
		else warnings.push(`${text}; this clone has no v* release tags, so rollbacks cannot be detected.`);
		return { errors, warnings };
	}

	if (!own.includes(declaredTag)) {
		errors.push({ message: `the declared tag ${declaredTag} does not match the commit: this clone tags it ${own.join(', ')}` });
		return { errors, warnings };
	}
	const highest = newestTag(own);
	if (newest !== highest) {
		errors.push({
			message: `the site serves ${highest}, but the newest release tag in this clone is ${newest}. This may be a rollback to an older (possibly vulnerable) build`,
			override: '--allow-older'
		});
	}
	if (!onMain) warnings.push('the commit is not on origin/main.');
	return { errors, warnings };
}
