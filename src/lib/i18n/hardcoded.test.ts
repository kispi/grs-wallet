import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const SRC = join(import.meta.dirname, '..', '..');

/** Literals that may appear as-is: the coin ticker. */
const ALLOWED = new Set(['GRS']);
/** Components that draw mnemonic words (wordlist content, not UI copy). */
const ALLOWED_FILES = [/MnemonicWords\.svelte$/];
/** Attributes whose value is read by people. Matched by exact name, so `data-title` is not one. */
const COPY_ATTRS = new Set([
	'placeholder',
	'aria-label',
	'aria-description',
	'title',
	'alt',
	'label',
	'heading',
	'message',
	'text',
	'confirmText',
	'cancelText'
]);

const HANGUL = /[ㄱ-ㆎ가-힣]/;
const ENGLISH_WORD = /[A-Za-z]{3,}|\b(?:OK|No)\b/;

function walk(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) walk(p, out);
		else if (p.endsWith('.svelte')) out.push(p);
	}
	return out;
}

/** Index just past the closing quote of the string literal starting at `i`. */
function skipString(s: string, i: number): number {
	const q = s[i];
	for (let j = i + 1; j < s.length; j++) {
		if (s[j] === '\\') j++;
		else if (s[j] === q) return j + 1;
	}
	return s.length;
}

/** Index just past the `}` matching the `{` at `i`, skipping strings and nested braces. */
function skipBraces(s: string, i: number): number {
	let depth = 0;
	for (let j = i; j < s.length; j++) {
		const c = s[j];
		if (c === "'" || c === '"' || c === '`') j = skipString(s, j) - 1;
		else if (c === '{') depth++;
		else if (c === '}' && --depth === 0) return j + 1;
	}
	return s.length;
}

/** Removes `i18n.xxx(...)` calls (balanced), whose string arguments are keys, not copy. */
function dropI18nCalls(expr: string): string {
	let out = '';
	for (let i = 0; i < expr.length; ) {
		const m = /^i18n\.\w+\(/.exec(expr.slice(i));
		if (!m || (i > 0 && /[\w.$]/.test(expr[i - 1]))) {
			out += expr[i++];
			continue;
		}
		let depth = 0;
		let j = i + m[0].length - 1;
		for (; j < expr.length; j++) {
			const c = expr[j];
			if (c === "'" || c === '"' || c === '`') j = skipString(expr, j) - 1;
			else if (c === '(') depth++;
			else if (c === ')' && --depth === 0) break;
		}
		i = j + 1;
	}
	return out;
}

function isCopy(text: string): boolean {
	const t = text.replace(/&\w+;/g, ' ').trim();
	return !!t && !ALLOWED.has(t) && (HANGUL.test(t) || ENGLISH_WORD.test(t));
}

/** Inside an expression only phrases and capitalised words are copy; lowercase tokens are identifiers, keys or CSS. */
function isExprCopy(body: string): boolean {
	const t = body.replace(/<[^>]*>/g, ' ').replace(/&\w+;/g, ' ');
	return HANGUL.test(t) || /[A-Za-z]\s+[A-Za-z]/.test(t) || /(?:^|\s)[A-Z][a-z]+/.test(t);
}

/** String literals inside a `{…}` expression that read like copy. `{#if}`, `{/if}` and `{:else}` hold none; `{@const}`, `{@html}` and `{@render}` do. */
function exprLiterals(brace: string): string[] {
	const inner = brace.slice(1, -1);
	if (/^\s*[#/:]/.test(inner)) return [];
	const found: string[] = [];
	const src = dropI18nCalls(inner);
	for (let i = 0; i < src.length; i++) {
		const c = src[i];
		if (c === "'" || c === '"' || c === '`') {
			const end = skipString(src, i);
			const body = src.slice(i + 1, end - 1);
			const isKey = /\[\s*$/.test(src.slice(0, i)) && /^\s*\]/.test(src.slice(end));
			if (!isKey && isExprCopy(c === '`' ? body.replace(/\$\{[^}]*\}/g, ' ') : body)) found.push(body.trim());
			i = end - 1;
		}
	}
	return found;
}

/** Returns literal user-visible strings found in a .svelte file's markup. */
function findLiterals(source: string): string[] {
	const found: string[] = [];
	let text = '';
	const flushText = () => {
		if (isCopy(text)) found.push(text.trim());
		text = '';
	};
	const s = source;
	for (let i = 0; i < s.length; ) {
		if (s.startsWith('<!--', i)) {
			const end = s.indexOf('-->', i);
			i = end < 0 ? s.length : end + 3;
		} else if (s[i] === '{') {
			const end = skipBraces(s, i);
			found.push(...exprLiterals(s.slice(i, end)));
			i = end;
		} else if (s.startsWith('</', i)) {
			flushText();
			const end = s.indexOf('>', i);
			i = end < 0 ? s.length : end + 1;
		} else if (s[i] === '<' && /[A-Za-z]/.test(s[i + 1] ?? '')) {
			flushText();
			const name = /^<([\w:.-]+)/.exec(s.slice(i))![1];
			i += name.length + 1;
			// Attributes, until the `>` that is outside quotes and braces.
			while (i < s.length && s[i] !== '>') {
				if (/\s|\//.test(s[i])) {
					i++;
					continue;
				}
				if (s[i] === '{') {
					const end = skipBraces(s, i); // spread or shorthand
					i = end;
					continue;
				}
				const attr = /^[^\s=>/{]+/.exec(s.slice(i))?.[0] ?? s[i];
				i += attr.length;
				if (s[i] !== '=') continue;
				i++;
				const copy = COPY_ATTRS.has(attr);
				if (s[i] === '"' || s[i] === "'") {
					const end = skipString(s, i);
					const value = s.slice(i + 1, end - 1);
					if (copy) {
						let plain = '';
						for (let k = 0; k < value.length; ) {
							if (value[k] === '{') {
								const e = skipBraces(value, k);
								found.push(...exprLiterals(value.slice(k, e)));
								k = e;
							} else plain += value[k++];
						}
						if (isCopy(plain)) found.push(plain.trim());
					}
					i = end;
				} else if (s[i] === '{') {
					const end = skipBraces(s, i);
					if (copy) found.push(...exprLiterals(s.slice(i, end)));
					i = end;
				} else {
					const bare = /^[^\s>]*/.exec(s.slice(i))![0];
					if (copy && isCopy(bare)) found.push(bare);
					i += bare.length;
				}
			}
			i++; // the `>`
			if (name === 'script' || name === 'style') {
				const close = s.indexOf(`</${name}>`, i);
				i = close < 0 ? s.length : close + name.length + 3;
			}
		} else {
			text += s[i++];
		}
	}
	flushText();
	return found;
}

test('findLiterals catches literals', () => {
	expect(findLiterals('<h1>Send coins</h1>')).toEqual(['Send coins']);
	expect(findLiterals('<p>보내기</p>')).toEqual(['보내기']);
	expect(findLiterals('<input placeholder="Address" />')).toEqual(['Address']);
	expect(findLiterals('<img alt="logo" aria-label="Close" title=\'Hello\' />')).toEqual(['logo', 'Close', 'Hello']);
});

test('findLiterals catches string literals inside expressions', () => {
	expect(findLiterals("<p>{ok ? 'Yes' : 'No'}</p>")).toEqual(['Yes', 'No']);
	expect(findLiterals("<button aria-label={'Close'}>x</button>")).toEqual(['Close']);
	expect(findLiterals("<p>{ok ? '예' : i18n.t('a.b')}</p>")).toEqual(['예']);
	expect(findLiterals('<p>{`Total ${n}`}</p>')).toEqual(['Total ${n}']);
	expect(findLiterals('<input placeholder="Send {n} now" />')).toEqual(['Send  now']);
});

test('findLiterals scans {@const}, {@html} and {@render} expressions', () => {
	expect(findLiterals('{@const label = ok ? "Yes please" : "no"}<p>{label}</p>')).toEqual(['Yes please']);
	expect(findLiterals('{@html "<b>Hello</b>"}')).toEqual(['<b>Hello</b>']);
	expect(findLiterals('{@render row("Total price")}')).toEqual(['Total price']);
	expect(findLiterals('{@const label = i18n.t("a.b")}{@render row(label)}')).toEqual([]);
});

test('findLiterals treats lowercase tokens and bracket keys in expressions as identifiers', () => {
	expect(findLiterals('<p>{map["some key"]}</p>')).toEqual([]);
	expect(findLiterals("<p>{fmt(x, 'decimal')}</p>")).toEqual([]);
	expect(findLiterals("<p>{kind === 'button' ? 'p2wpkh' : 'send.title'}</p>")).toEqual([]);
	expect(findLiterals('<p>{`bg-red ${x}`}</p>')).toEqual([]);
	expect(findLiterals('<p>{ok ? "Close" : "close it"}</p>')).toEqual(['Close', 'close it']);
	expect(findLiterals('<p>{ok ? "닫기" : x}</p>')).toEqual(['닫기']);
});

test('findLiterals checks component copy props and two-letter words', () => {
	for (const attr of ['label', 'heading', 'message', 'text', 'confirmText', 'cancelText', 'aria-description']) {
		expect(findLiterals(`<Modal ${attr}="Delete wallet" />`), attr).toEqual(['Delete wallet']);
		expect(findLiterals(`<Modal ${attr}={i18n.t("a.b")} />`), attr).toEqual([]);
	}
	expect(findLiterals('<input value="Hello" />')).toEqual([]);
	expect(findLiterals('<button>OK</button>')).toEqual(['OK']);
	expect(findLiterals('<button>No</button>')).toEqual(['No']);
	expect(findLiterals('<p>{n} to</p>')).toEqual([]);
});

test('findLiterals ignores i18n text, numbers, tickers and non-copy attributes', () => {
	expect(findLiterals('<p>{i18n.t("a.b")}</p>')).toEqual([]);
	expect(findLiterals('<p>{i18n.t("a.b", { name: "x" })} GRS</p>')).toEqual([]);
	expect(findLiterals('<button aria-label={i18n.t("a")}>{x}</button>')).toEqual([]);
	expect(findLiterals('<p>1 ({n})</p>')).toEqual([]);
	expect(findLiterals('<p data-title="Hello" class="text-lg">{x}</p>')).toEqual([]);
	expect(findLiterals('<p class={on ? "bg-red" : ""}>{x}</p>')).toEqual([]);
	expect(findLiterals('{#if mode === "send"}<p>{x}</p>{/if}')).toEqual([]);
	expect(findLiterals('<!-- Hello there --><p>{x}</p>')).toEqual([]);
});

test('findLiterals handles arrow functions in handlers', () => {
	expect(findLiterals('<button onclick={() => go()}>{i18n.t("send.title")}</button>')).toEqual([]);
	expect(findLiterals('<button onclick={() => go()}>Send</button>')).toEqual(['Send']);
	expect(findLiterals('<button onclick={() => { a(); b("x"); }}>{i18n.t("k")}</button>')).toEqual([]);
});

test('findLiterals ignores script and style blocks', () => {
	expect(findLiterals('<script lang="ts">const s: Array<string> = ["Hello world"]; if (a > b) {}</script><p>{s}</p>')).toEqual([]);
	expect(findLiterals('<style>p > a { content: "Hello world"; }</style><p>{s}</p>')).toEqual([]);
	expect(findLiterals('<script>let a = 1;</script><h1>Title</h1>')).toEqual(['Title']);
});

test('no hardcoded user-facing text in .svelte files', () => {
	const files = walk(SRC);
	expect(files.length).toBeGreaterThan(0);
	const offenders: string[] = [];
	for (const file of files) {
		if (ALLOWED_FILES.some((re) => re.test(file))) continue;
		for (const lit of findLiterals(readFileSync(file, 'utf8'))) offenders.push(`${file}: ${lit}`);
	}
	expect(offenders).toEqual([]);
});
