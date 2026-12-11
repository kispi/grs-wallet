import { expect, test } from 'vitest';
import { restoreRequest } from './restoreRequest.svelte.js';

test('a request is taken exactly once', () => {
	expect(restoreRequest.take()).toBe(false);
	restoreRequest.request();
	expect(restoreRequest.requested).toBe(true);
	expect(restoreRequest.take()).toBe(true);
	expect(restoreRequest.take()).toBe(false);
});
