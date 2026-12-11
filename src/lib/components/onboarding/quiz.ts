/** How many words the person is asked to type back. */
export const QUIZ_SIZE = 3;
const WORD_COUNT = 12;

/** Picks `QUIZ_SIZE` distinct word positions (0-based), ascending. `rng` returns a number in [0, 1). */
export function pickQuizPositions(rng: () => number): number[] {
	const picked = new Set<number>();
	while (picked.size < QUIZ_SIZE) picked.add(Math.min(WORD_COUNT - 1, Math.floor(rng() * WORD_COUNT)));
	return [...picked].sort((a, b) => a - b);
}

/** One result per position: true when the typed word is the phrase's word there (case and edge spaces ignored). */
export function checkQuiz(mnemonic: string, positions: number[], answers: string[]): boolean[] {
	const words = mnemonic.split(' ');
	return positions.map((p, i) => {
		const answer = (answers[i] ?? '').trim().toLowerCase();
		return answer !== '' && answer === words[p];
	});
}
