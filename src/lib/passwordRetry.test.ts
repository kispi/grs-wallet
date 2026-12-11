import { expect, it } from 'vitest';
import { withPasswordRetry } from './passwordRetry.js';

const wrong = Object.assign(new Error('x'), { code: 'vault.wrongPassword' });

it('asks again with the error message until the password works', async () => {
	const answers = ['bad1', 'bad2', 'good'];
	const messages: (string | undefined)[] = [];
	const result = await withPasswordRetry(
		async (m) => (messages.push(m), answers.shift() ?? null),
		async (p) => {
			if (p !== 'good') throw wrong;
			return 'done';
		},
		'first',
		() => 'Wrong password'
	);
	expect(result).toBe('done');
	expect(messages).toEqual(['first', 'Wrong password', 'Wrong password']);
});

it('resolves null when the person cancels, even after a wrong try', async () => {
	const answers: (string | null)[] = ['bad', null];
	const result = await withPasswordRetry(
		async () => answers.shift() ?? null,
		async () => {
			throw wrong;
		},
		undefined,
		() => 'm'
	);
	expect(result).toBeNull();
});

it('does not retry other failures', async () => {
	await expect(
		withPasswordRetry(
			async () => 'pw',
			async () => {
				throw Object.assign(new Error('y'), { code: 'send.inProgress' });
			},
			undefined,
			() => 'm'
		)
	).rejects.toMatchObject({ code: 'send.inProgress' });
});
