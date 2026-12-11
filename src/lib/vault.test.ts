import { describe, expect, it } from 'vitest';
import { DEFAULT_KDF, decryptMnemonic, encryptMnemonic, VaultError, type VaultRecord } from './vault.js';
import { decryptWith, encryptWith, type RawVaultRecord } from './vault.internal.js';

const MNEMONIC = 'legal winner thank year wave sausage worth useful legal winner thank yellow';
const PASSWORD = 'correct horse battery';
const FAST = { N: 1024, r: 8, p: 1 };
const encryptFast = (m: string, p: string) => encryptWith(m, p, FAST);
const decryptFast = (r: unknown, p: string) => decryptWith(r, p, FAST);

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const unb64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

async function codeOf(p: Promise<unknown>): Promise<string | undefined> {
	try {
		await p;
	} catch (e) {
		if (e instanceof VaultError) return e.code;
		throw e;
	}
	return undefined;
}

describe('vault', () => {
	it('defaults to the specified scrypt parameters', () => {
		expect(DEFAULT_KDF).toEqual({ name: 'scrypt', N: 131072, r: 8, p: 1 });
	});

	it('round-trips with default parameters', async () => {
		const rec = await encryptMnemonic(MNEMONIC, PASSWORD);
		expect(rec.kdf).toEqual({ name: 'scrypt', N: 131072, r: 8, p: 1 });
		expect(rec.version).toBe(1);
		expect(b64(rec.salt).length).toBe(16);
		expect(b64(rec.nonce).length).toBe(12);
		expect(await decryptMnemonic(rec, PASSWORD)).toBe(MNEMONIC);
	});

	it('round-trips with injected parameters', async () => {
		const rec = await encryptFast(MNEMONIC, PASSWORD);
		expect(rec.kdf.N).toBe(1024);
		expect(await decryptFast(rec, PASSWORD)).toBe(MNEMONIC);
	});

	it('rejects a wrong password', async () => {
		const rec = await encryptFast(MNEMONIC, PASSWORD);
		expect(await codeOf(decryptFast(rec, 'another password'))).toBe('vault.wrongPassword');
	});

	it('rejects a 9-character password and accepts 10', async () => {
		expect(await codeOf(encryptFast(MNEMONIC, '123456789'))).toBe('vault.weakPassword');
		expect(await codeOf(encryptFast(MNEMONIC, '1234567890'))).toBeUndefined();
	});

	it('counts password length after NFKC normalization', async () => {
		// 10 fullwidth digits normalize to 10 ASCII digits; 9 stay 9.
		expect(await codeOf(encryptFast(MNEMONIC, '１２３４５６７８９'))).toBe('vault.weakPassword');
		expect(await codeOf(encryptFast(MNEMONIC, '１２３４５６７８９０'))).toBeUndefined();
	});

	it('uses fresh salt, nonce and ciphertext every time', async () => {
		const a = await encryptFast(MNEMONIC, PASSWORD);
		const b = await encryptFast(MNEMONIC, PASSWORD);
		expect(a.salt).not.toBe(b.salt);
		expect(a.nonce).not.toBe(b.nonce);
		expect(a.ciphertext).not.toBe(b.ciphertext);
	});

	it('leaks no mnemonic word or password in the serialized record', async () => {
		const rec = await encryptFast(MNEMONIC, PASSWORD);
		const json = JSON.stringify(rec);
		for (const word of new Set(MNEMONIC.split(' '))) expect(json).not.toContain(word);
		expect(json).not.toContain(PASSWORD);
	});

	it('detects a single flipped ciphertext byte', async () => {
		const rec = await encryptFast(MNEMONIC, PASSWORD);
		const ct = b64(rec.ciphertext);
		ct[0] ^= 1;
		expect(await codeOf(decryptFast({ ...rec, ciphertext: unb64(ct) }, PASSWORD))).toBe(
			'vault.wrongPassword'
		);
	});

	it('rejects unsupported versions', async () => {
		const rec = await encryptFast(MNEMONIC, PASSWORD);
		const v2 = { ...rec, version: 2 } as unknown as VaultRecord;
		expect(await codeOf(decryptFast(v2, PASSWORD))).toBe('vault.unsupported');
	});

	it('rejects unsupported kdf names', async () => {
		const rec = await encryptFast(MNEMONIC, PASSWORD);
		const bad = { ...rec, kdf: { ...rec.kdf, name: 'pbkdf2' } } as unknown as VaultRecord;
		expect(await codeOf(decryptFast(bad, PASSWORD))).toBe('vault.unsupported');
	});

	it('derives the same key for composed and decomposed Korean passwords', async () => {
		const composed = '비밀번호열글자이상'.normalize('NFC') + '입니다';
		const decomposed = composed.normalize('NFD');
		expect(composed).not.toBe(decomposed);
		const rec = await encryptFast(MNEMONIC, composed);
		expect(await decryptFast(rec, decomposed)).toBe(MNEMONIC);
	});

	describe('public decrypt pins the KDF parameters', () => {
		const base = async () => ({ ...(await encryptFast(MNEMONIC, PASSWORD)) });
		const variants: [string, (r: RawVaultRecord) => unknown][] = [
			['N=1024', (r) => ({ ...r, kdf: { ...r.kdf, N: 1024 } })],
			['N=2^20', (r) => ({ ...r, kdf: { ...r.kdf, N: 2 ** 20 } })],
			['r=16', (r) => ({ ...r, kdf: { ...r.kdf, N: 131072, r: 16 } })],
			['p=2', (r) => ({ ...r, kdf: { ...r.kdf, N: 131072, p: 2 } })],
			['non-scrypt', (r) => ({ ...r, kdf: { ...r.kdf, N: 131072, name: 'pbkdf2' } })],
			['null record', () => null],
			['missing salt', (r) => ({ ...r, kdf: DEFAULT_KDF, salt: undefined })],
			['non-string nonce', (r) => ({ ...r, kdf: DEFAULT_KDF, nonce: 5 })],
			['non-string ciphertext', (r) => ({ ...r, kdf: DEFAULT_KDF, ciphertext: {} })]
		];
		for (const [name, mutate] of variants) {
			it(`rejects ${name} as unsupported without running scrypt`, async () => {
				const rec = mutate(await base()) as VaultRecord;
				const t0 = performance.now();
				expect(await codeOf(decryptMnemonic(rec, PASSWORD))).toBe('vault.unsupported');
				expect(performance.now() - t0).toBeLessThan(200);
			});
		}
	});
});
