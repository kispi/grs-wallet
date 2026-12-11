import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const SRC = join(import.meta.dirname, '..', '..');

/** Literals that may appear as-is: the coin ticker and the brand name. */
const ALLOWED = new Set(['GRS', 'GRS Wallet']);
/** Components that draw mnemonic words (wordlist content, not UI copy). */
const ALLOWED_FILES = [/MnemonicWords\.svelte$/];

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const ENGLISH_WORD = /[A-Za-z]{3,}/;

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) walk(p, out);
		else if (p.endsWith('.svelte')) out.push(p);
	}
	return out;
}

/** Returns literal user-visible strings found in a .svelte file's markup. */
function findLiterals(source: string): string[] {
	const markup = source
		.replace(/<script[\s\S]*?<\/script>/g, '')
		.replace(/<style[\s\S]*?<\/style>/g, '')
		.replace(/<!--[\s\S]*?-->/g, '');
	const found: string[] = [];
	const flag = (raw: string) => {
		const text = raw.replace(/\{[^}]*\}/g, ' ').replace(/&\w+;/g, ' ').trim();
		if (!text || ALLOWED.has(text)) return;
		if (HANGUL.test(text) || ENGLISH_WORD.test(text)) found.push(text);
	};
	// Attributes with a quoted literal value.
	for (const m of markup.matchAll(/\b(?:placeholder|aria-label|title|alt)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
		flag(m[1] ?? m[2]);
	}
	// Text nodes: anything between a tag end and the next tag start, outside attribute values.
	const withoutTags = markup.replace(/<[^>]*>/g, '\u0000');
	// `{#if}`/`{/if}`/`{@render}` blocks carry no copy; dropped by the brace strip in flag().
	for (const chunk of withoutTags.split('\u0000')) flag(chunk);
	return found;
}

test('findLiterals catches literals and ignores expressions', () => {
	expect(findLiterals('<h1>Send coins</h1>')).toEqual(['Send coins']);
	expect(findLiterals('<p>보내기</p>')).toEqual(['보내기']);
	expect(findLiterals('<input placeholder="Address" />')).toEqual(['Address']);
	expect(findLiterals('<img alt="logo" aria-label="Close" />')).toEqual(['logo', 'Close']);
	expect(findLiterals('<p>{i18n.t("a.b")}</p>')).toEqual([]);
	expect(findLiterals('<p>{i18n.t("a.b")} GRS</p>')).toEqual([]);
	expect(findLiterals('<button aria-label={i18n.t("a")}>{x}</button>')).toEqual([]);
	expect(findLiterals('<script>const s = "Hello world";</script><p>{s}</p>')).toEqual([]);
	expect(findLiterals('<p>1 ({n})</p>')).toEqual([]);
});

test('no hardcoded user-facing text in .svelte files', () => {
	const offenders: string[] = [];
	for (const file of walk(SRC)) {
		if (ALLOWED_FILES.some((re) => re.test(file))) continue;
		for (const lit of findLiterals(readFileSync(file, 'utf8'))) offenders.push(`${file}: ${lit}`);
	}
	expect(offenders).toEqual([]);
});
