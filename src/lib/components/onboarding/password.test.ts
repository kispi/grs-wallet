import { describe, expect, test } from 'vitest';
import { checkNewPassword } from './password.js';

describe('checkNewPassword', () => {
	test('accepts ten or more characters that match', () => {
		expect(checkNewPassword('0123456789', '0123456789')).toEqual({ password: null, confirm: null });
	});

	test('flags a short password', () => {
		expect(checkNewPassword('123456789', '123456789')).toEqual({ password: 'vault.weakPassword', confirm: null });
	});

	test('flags a mismatch under the confirmation field, whatever the length', () => {
		expect(checkNewPassword('0123456789', '0123456780')).toEqual({ password: null, confirm: 'onboarding.passwordMismatch' });
		expect(checkNewPassword('short', 'shor')).toEqual({ password: 'vault.weakPassword', confirm: 'onboarding.passwordMismatch' });
	});

	test('counts characters after NFKC, like the vault', () => {
		const nine = '１２３４５６７８９'; // full-width digits, 9 characters
		const ten = '１２３４５６７８９０';
		expect(checkNewPassword(nine, nine).password).toBe('vault.weakPassword');
		expect(checkNewPassword(ten, ten).password).toBeNull();
	});

	test('composed and decomposed Korean count the same', () => {
		const composed = '한글비밀번호열글자입니다'.slice(0, 10).normalize('NFC');
		const decomposed = composed.normalize('NFD');
		expect(decomposed.length).toBeGreaterThan(composed.length);
		expect(checkNewPassword(composed, composed).password).toBeNull();
		expect(checkNewPassword(decomposed, decomposed).password).toBeNull();
		const nineComposed = composed.slice(0, 9);
		expect(checkNewPassword(nineComposed, nineComposed).password).toBe('vault.weakPassword');
		expect(checkNewPassword(nineComposed.normalize('NFD'), nineComposed.normalize('NFD')).password).toBe('vault.weakPassword');
	});
});
