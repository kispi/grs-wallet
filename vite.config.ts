import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

const commit = execSync('git rev-parse HEAD').toString().trim();
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
	// Shown in settings. Both values come from the commit, so the build stays reproducible.
	define: { __APP_VERSION__: JSON.stringify(pkg.version), __APP_COMMIT__: JSON.stringify(commit.slice(0, 7)) },
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter({ fallback: '200.html' }),
			// Deterministic version (commit SHA) keeps the build reproducible.
			version: { name: commit },
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'connect-src': ['self', 'wss:'],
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
		environment: 'node',
		// hashes-grs ships extensionless ESM imports that Node cannot resolve; let Vite bundle it.
		server: { deps: { inline: ['hashes-grs'] } },
		include: ['src/**/*.test.ts', 'tests/**/*.test.ts']
	}
});
