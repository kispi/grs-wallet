import { expect, test } from 'vitest';
import { Counter } from '#lib/runes.smoke.svelte.js';

test('.svelte.ts modules with $state load under vitest', () => {
	const counter = new Counter();
	expect(counter.value).toBe(0);
	counter.increment();
	expect(counter.value).toBe(1);
});
