/**
 * Asks for the password and runs `action` with it, asking again (with the error as the prompt's message) while the
 * password is wrong, so a typo does not throw away the whole flow. Resolves null when the person cancels; any other
 * failure is thrown.
 */
export async function withPasswordRetry<T>(
	ask: (message?: string) => Promise<string | null>,
	action: (password: string) => Promise<T>,
	firstMessage: string | undefined,
	describe: (error: unknown) => string
): Promise<T | null> {
	let message = firstMessage;
	for (;;) {
		const password = await ask(message);
		if (password === null) return null;
		try {
			return await action(password);
		} catch (e) {
			if ((e as { code?: unknown } | null)?.code !== 'vault.wrongPassword') throw e;
			message = describe(e);
		}
	}
}
