/** Whether `typed` is the confirmation phrase: ignores case, surrounding space and width variants (NFKC). */
export function phraseMatches(typed: string, phrase: string): boolean {
	const norm = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
	return norm(phrase) !== '' && norm(typed) === norm(phrase);
}
