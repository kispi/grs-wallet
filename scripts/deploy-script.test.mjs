import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sh = readFileSync(new URL('../deploy/deploy.sh', import.meta.url), 'utf8');
const at = (needle) => {
	const i = sh.indexOf(needle);
	expect(i, `deploy.sh should contain: ${needle}`).toBeGreaterThanOrEqual(0);
	return i;
};

describe('deploy/deploy.sh', () => {
	it('is valid bash', () => {
		expect(() => execFileSync('bash', ['-n', new URL('../deploy/deploy.sh', import.meta.url).pathname])).not.toThrow();
	});

	it('refuses the wrong Node, and checks AWS and GitHub access, before anything is built or uploaded', () => {
		const build = at('npm ci');
		for (const needle of ['node -v', '.nvmrc', 'aws sts get-caller-identity', 'gh auth status'])
			expect(at(needle), needle).toBeLessThan(build);
	});

	it('verifies the deployed site before it publishes the GitHub Release', () => {
		const verify = at('npm run verify-deployment');
		expect(verify).toBeGreaterThan(at('aws s3 cp build/service-worker.js'));
		expect(verify).toBeLessThan(at('gh release create'));
		expect(verify).toBeLessThan(at('gh release upload'));
	});

	it('the repository refuses a mismatching Node on install', () => {
		expect(readFileSync(new URL('../.npmrc', import.meta.url), 'utf8')).toMatch(/^engine-strict=true$/m);
	});
});
