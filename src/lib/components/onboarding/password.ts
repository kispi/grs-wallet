/** Same rule the vault enforces: ten characters after NFKC normalisation. */
export const MIN_PASSWORD_LENGTH = 10;

export interface PasswordProblems {
	/** Error codes to show under each field (null when fine). */
	password: 'vault.weakPassword' | null;
	confirm: 'onboarding.passwordMismatch' | null;
}

/** Problems to show under each password field. A mismatch is only reported once the password itself is long enough. */
export function checkNewPassword(password: string, confirm: string): PasswordProblems {
	const short = [...password.normalize('NFKC')].length < MIN_PASSWORD_LENGTH;
	return {
		password: short ? 'vault.weakPassword' : null,
		confirm: !short && password !== confirm ? 'onboarding.passwordMismatch' : null
	};
}
