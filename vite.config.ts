import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

/**
 * The commit this build is made from. Nothing else (no clock, no path) goes into the output.
 * `GRS_BUILD_COMMIT` pins it where there is no git checkout (a source tarball); it is also how the
 * verifier and the single-file build are told which commit they build.
 */
function buildCommit(): { full: string; dirty: boolean } {
	const pinned = process.env.GRS_BUILD_COMMIT;
	if (pinned) {
		if (!/^[0-9a-f]{40}$/.test(pinned)) throw new Error('GRS_BUILD_COMMIT must be a full 40-character lowercase commit SHA.');
		return { full: pinned, dirty: false };
	}
	try {
		const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
		// Ignored files (node_modules, build output) do not count; any other change makes the build "dirty".
		return { full: git('rev-parse', 'HEAD'), dirty: git('status', '--porcelain') !== '' };
	} catch {
		throw new Error(
			'Cannot determine the build commit: this is not a git checkout. Build from a clone of the repository, ' +
				'or set GRS_BUILD_COMMIT to the full 40-character commit SHA the sources belong to.'
		);
	}
}

const { full: commit, dirty } = buildCommit();
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
// A build from uncommitted changes can never match a release, and says so everywhere the commit is shown.
const versionName = dirty ? `${commit}-dirty` : commit;
const inline = process.env.BUNDLE === 'inline';

/**
 * The hash router rejects page options (`ssr`, `prerender`) in `+layout.ts`, and they are only needed
 * for the pathname router. So the single-file build reads its routes from a mirror of `src/routes`
 * (symlinks, generated fresh each time) that leaves that one file out.
 */
function mirrorRoutesWithoutPageOptions(): string {
	const out = '.svelte-kit/inline-routes';
	rmSync(out, { recursive: true, force: true });
	const walk = (dir: string) => {
		mkdirSync(join(out, relative('src/routes', dir)), { recursive: true });
		for (const entry of readdirSync(dir, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : 1))) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (path !== join('src/routes', '+layout.ts')) {
				const link = join(out, relative('src/routes', path));
				symlinkSync(relative(dirname(link), path), link);
			}
		}
	};
	walk('src/routes');
	return out;
}

export default defineConfig({
	// Shown in settings. All values come from the commit, so the build stays reproducible.
	define: {
		__APP_VERSION__: JSON.stringify(pkg.version),
		__APP_COMMIT__: JSON.stringify(commit.slice(0, 7) + (dirty ? '-dirty' : '')),
		__APP_COMMIT_FULL__: JSON.stringify(commit)
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			// BUNDLE=inline: one HTML file with every script and style inline, to open from disk. It has no
			// server to resolve paths, so it routes by hash, registers no service worker and links no manifest.
			adapter: inline
				? adapter({ pages: 'build-inline', assets: 'build-inline', fallback: 'wallet.html' })
				: adapter({ fallback: '200.html' }),
			...(inline
				? {
						output: { bundleStrategy: 'inline' as const },
						router: { type: 'hash' as const },
						serviceWorker: { register: false as const },
						files: {
							routes: mirrorRoutesWithoutPageOptions(),
							appTemplate: 'src/app.inline.html',
							// No worker file, so none is built.
							serviceWorker: '.svelte-kit/none'
						}
					}
				: {}),
			// Deterministic version (commit SHA) keeps the build reproducible.
			version: { name: versionName },
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					// Electrum servers (the person may pick any), and the two price services.
					'connect-src': ['self', 'wss:', 'https://api.coingecko.com', 'https://api.coinpaprika.com'],
					'img-src': ['self', 'data:', 'blob:'],
					'style-src': ['self', 'unsafe-inline'],
					'worker-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['none']
				}
			}
		})
	],
	test: {
		// Key derivation and signing in pure JS take seconds on a busy machine.
		testTimeout: 60_000,
		environment: 'node',
		// hashes-grs ships extensionless ESM imports that Node cannot resolve; let Vite bundle it.
		server: { deps: { inline: ['hashes-grs'] } },
		include: ['src/**/*.test.ts', 'tests/**/*.test.ts', 'scripts/**/*.test.mjs']
	}
});
