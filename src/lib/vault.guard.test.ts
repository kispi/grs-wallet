import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('..', import.meta.url).pathname; // src/

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return sources(path);
		return /\.(ts|js|svelte)$/.test(name) ? [path] : [];
	});
}

describe('vault.internal.ts', () => {
	// It exposes encrypt/decrypt with caller-chosen KDF parameters, which only the pinned wrappers in vault.ts and the
	// tests of the vault itself may use.
	it('is imported by vault.ts and by vault tests only', () => {
		const importers = sources(ROOT)
			.filter((f) => /vault\.internal(\.js)?['"]/.test(readFileSync(f, 'utf8')))
			.map((f) => relative(ROOT, f))
			.sort();
		expect(importers).toEqual(['lib/vault.test.ts', 'lib/vault.ts']);
	});
});
