import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { en } from './en.js';
import { ko } from './ko.js';

const SRC = join(import.meta.dirname, '..', '..');

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) walk(p, out);
		else out.push(p);
	}
	return out;
}

describe('dictionary parity', () => {
	test('both dictionaries have the same keys', () => {
		const a = Object.keys(en).sort();
		const b = Object.keys(ko).sort();
		expect(a.filter((k) => !b.includes(k))).toEqual([]);
		expect(b.filter((k) => !a.includes(k))).toEqual([]);
	});

	test('no empty strings', () => {
		for (const dict of [en, ko] as Record<string, string>[]) {
			for (const [k, v] of Object.entries(dict)) expect(v.trim(), k).not.toBe('');
		}
	});

	test('placeholders match between languages', () => {
		const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
		for (const k of Object.keys(en) as (keyof typeof en)[]) {
			expect(names(ko[k]), k).toEqual(names(en[k]));
		}
	});
});

describe('error codes', () => {
	test('every error code in the source has an errors.<code> entry in both languages', () => {
		const codes = new Set<string>();
		for (const file of walk(SRC)) {
			if (!/\.(ts|svelte)$/.test(file) || /\.test\.ts$/.test(file)) continue;
			const text = readFileSync(file, 'utf8');
			// `export type XxxErrorCode = 'a.b' | 'c.d';`
			for (const m of text.matchAll(/type\s+\w*ErrorCode\w*\s*=([^;]*);/g)) {
				for (const lit of m[1].matchAll(/'([\w.]+)'/g)) codes.add(lit[1]);
			}
			// `code = 'a.b' as const`
			for (const m of text.matchAll(/\bcode\s*=\s*'([\w.]+)'/g)) codes.add(m[1]);
		}
		// Guard against the scan silently finding nothing: 23 codes existed when this was written.
		expect(codes.size).toBeGreaterThanOrEqual(23);
		for (const code of codes) {
			expect(en, code).toHaveProperty(['errors.' + code]);
			expect(ko, code).toHaveProperty(['errors.' + code]);
		}
	});

	test('errors.unknown exists', () => {
		expect(en['errors.unknown']).toBeTruthy();
		expect(ko['errors.unknown']).toBeTruthy();
	});
});
