import { wordlist } from '@scure/bip39/wordlists/english.js';
import { MnemonicError, normalizeMnemonic, parseMnemonic, type MnemonicErrorCode } from '#lib/grs/keys.js';

const KNOWN = new Set(wordlist);
const MAX_WORDS = 24;

/**
 * The error to show while a recovery phrase is being typed, or null. Quieter than `parseMnemonic`: a short phrase or a
 * half-typed last word is not an error yet. The caller still uses `parseMnemonic` to decide whether the phrase is usable.
 */
export function liveMnemonicError(input: string): MnemonicErrorCode | null {
	const words = normalizeMnemonic(input).split(' ').filter(Boolean);
	if (words.length === 0) return null;
	if (words.length > MAX_WORDS) return 'mnemonic.wordCount';
	const typing = !/\s$/u.test(input);
	const done = typing ? words.slice(0, -1) : words;
	if (done.some((w) => !KNOWN.has(w))) return 'mnemonic.unknownWord';
	if (typing) {
		const last = words[words.length - 1];
		if (!wordlist.some((w) => w.startsWith(last))) return 'mnemonic.unknownWord';
	}
	try {
		parseMnemonic(input);
	} catch (e) {
		if (e instanceof MnemonicError && e.code === 'mnemonic.checksum') return e.code;
	}
	return null;
}
