import { expect, test } from 'vitest';

test('bigint arithmetic works', () => {
	expect(1n + 1n).toBe(2n);
});
