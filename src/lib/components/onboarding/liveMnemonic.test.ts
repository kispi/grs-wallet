import { describe, expect, test } from 'vitest';
import { liveMnemonicError } from './liveMnemonic.js';

const VALID = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const BAD_CHECKSUM = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon';

describe('liveMnemonicError', () => {
	test('says nothing for empty input and a valid phrase', () => {
		expect(liveMnemonicError('')).toBeNull();
		expect(liveMnemonicError('   ')).toBeNull();
		expect(liveMnemonicError(VALID)).toBeNull();
	});

	test('stays quiet while words are still being typed', () => {
		expect(liveMnemonicError('abandon')).toBeNull();
		expect(liveMnemonicError('abandon abandon ')).toBeNull();
		// 13 words is between valid lengths: not an error yet.
		expect(liveMnemonicError(`${VALID} about`)).toBeNull();
	});

	test('a partial last word is fine while it can still become a real word', () => {
		expect(liveMnemonicError('abandon aban')).toBeNull();
		expect(liveMnemonicError('abandon abandonx')).toBe('mnemonic.unknownWord');
	});

	test('flags a finished unknown word as soon as a space follows it', () => {
		expect(liveMnemonicError('abandon abandonx ')).toBe('mnemonic.unknownWord');
		expect(liveMnemonicError('zzzz abandon ')).toBe('mnemonic.unknownWord');
	});

	test('flags a bad checksum on a complete phrase', () => {
		expect(liveMnemonicError(BAD_CHECKSUM)).toBe('mnemonic.checksum');
	});

	test('flags too many words', () => {
		expect(liveMnemonicError(Array(25).fill('abandon').join(' '))).toBe('mnemonic.wordCount');
	});

	test('ignores case and odd whitespace', () => {
		expect(liveMnemonicError(`  ${VALID.toUpperCase().replaceAll(' ', '\n')}  `)).toBeNull();
	});
});
