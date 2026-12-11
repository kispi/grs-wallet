import { describe, expect, it } from 'vitest';
import { phraseMatches } from './confirmPhrase.js';

describe('phraseMatches', () => {
	it('accepts the phrase, ignoring case and surrounding or repeated spaces', () => {
		expect(phraseMatches('delete', 'DELETE')).toBe(true);
		expect(phraseMatches('  Delete  ', 'delete')).toBe(true);
		expect(phraseMatches('지갑  삭제', '지갑 삭제')).toBe(true);
	});
	it('accepts full-width letters', () => {
		expect(phraseMatches('ＤＥＬＥＴＥ', 'delete')).toBe(true);
	});
	it('rejects anything else, including a prefix, an empty entry and an empty phrase', () => {
		expect(phraseMatches('delet', 'delete')).toBe(false);
		expect(phraseMatches('', 'delete')).toBe(false);
		expect(phraseMatches('x', '')).toBe(false);
		expect(phraseMatches('', '')).toBe(false);
	});
});
