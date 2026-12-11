import { execSync } from 'node:child_process';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			adapter: adapter({ fallback: '200.html' }),
			// Deterministic version (commit SHA) keeps the build reproducible.
			version: { name: execSync('git rev-parse HEAD').toString().trim() },
			csp: {
				mode: 'hash',
				directives: {
					'default-src': ['self'],
					'connect-src': ['self', 'wss:'],
					'img-src': ['self', 'data:', 'blob:'],
					'style-src': ['self', 'unsafe-inline'],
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
