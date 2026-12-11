const MAX_LENGTH = 200;

/**
 * Returns the server address as `wss://host[:port]` if it is a usable wss URL, otherwise null.
 * Plaintext sockets would expose every address the wallet asks about, so only wss is accepted.
 * Credentials, paths, queries and fragments are refused rather than silently dropped.
 */
export function validateServerUrl(text: string): string | null {
	const t = text.trim();
	if (!t || t.length > MAX_LENGTH || /\s/.test(t) || /[?#]/.test(t)) return null;
	try {
		const u = new URL(t);
		if (u.protocol !== 'wss:' || !u.hostname || u.username || u.password || u.pathname !== '/') return null;
		return `wss://${u.host}`;
	} catch {
		return null;
	}
}
