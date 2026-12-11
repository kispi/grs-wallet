import { describe, expect, test } from 'vitest';
import { checkNewPassword } from './password.js';
import { checkQuiz, pickQuizPositions, QUIZ_SIZE } from './quiz.js';

const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
// Distinct words so a wrong position is detectable.
const WORDS = 'one two three four five six seven eight nine ten eleven twelve';

/** A deterministic rng that replays the given values, then repeats the last. */
const seq = (...v: number[]) => {
	let i = 0;
	return () => v[Math.min(i++, v.length - 1)];
};

describe('pickQuizPositions', () => {
	test('returns three distinct ascending positions inside the phrase', () => {
		for (let n = 0; n < 200; n++) {
			const p = pickQuizPositions(Math.random);
			expect(p).toHaveLength(QUIZ_SIZE);
			expect(new Set(p).size).toBe(QUIZ_SIZE);
			expect([...p].sort((a, b) => a - b)).toEqual(p);
			for (const x of p) expect(Number.isInteger(x) && x >= 0 && x < 12).toBe(true);
		}
	});

	test('skips a repeated draw instead of returning duplicates', () => {
		// 0.5 -> 6 three times, then 0 -> 0, then 0.99 -> 11.
		expect(pickQuizPositions(seq(0.5, 0.5, 0.5, 0, 0.99))).toEqual([0, 6, 11]);
	});

	test('rng just below 1 stays in range', () => {
		expect(pickQuizPositions(seq(0.999999, 0, 0.5))).toEqual([0, 6, 11]);
	});
});

describe('checkQuiz', () => {
	test('marks each answer right or wrong', () => {
		expect(checkQuiz(WORDS, [0, 4, 11], ['one', 'five', 'twelve'])).toEqual([true, true, true]);
		expect(checkQuiz(WORDS, [0, 4, 11], ['one', 'six', 'twelve'])).toEqual([true, false, true]);
	});

	test('ignores case and surrounding spaces', () => {
		expect(checkQuiz(WORDS, [2], ['  Three '])).toEqual([true]);
	});

	test('an empty or missing answer is wrong', () => {
		expect(checkQuiz(WORDS, [0, 1], ['', undefined as unknown as string])).toEqual([false, false]);
	});

	test('a word from another position is wrong', () => {
		expect(checkQuiz(MNEMONIC, [11], ['abandon'])).toEqual([false]);
		expect(checkQuiz(MNEMONIC, [11], ['about'])).toEqual([true]);
	});
});

describe('checkNewPassword', () => {
	test('accepts ten or more characters that match', () => {
		expect(checkNewPassword('0123456789', '0123456789')).toEqual({ password: null, confirm: null });
	});

	test('flags a short password, even when the confirmation is empty', () => {
		expect(checkNewPassword('123456789', '123456789')).toEqual({ password: 'vault.weakPassword', confirm: null });
	});

	test('flags a mismatch under the confirmation field only', () => {
		expect(checkNewPassword('0123456789', '0123456780')).toEqual({
			password: null,
			confirm: 'onboarding.passwordMismatch'
		});
	});
});
