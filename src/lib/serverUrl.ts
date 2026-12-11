/**
 * Returns the trimmed server address if it is a usable `wss://` URL, otherwise null.
 * Plaintext sockets would expose every address the wallet asks about, so only wss is accepted.
 */
export function validateServerUrl(text: string): string | null {
	const t = text.trim();
	try {
		const u = new URL(t);
		if (u.protocol !== 'wss:' || !u.hostname || u.username || u.password) return null;
		return t;
	} catch {
		return null;
	}
}
