import { expect, test } from 'vitest';
import { createBackStack } from '#lib/backStack.js';
import { isPristine } from '#lib/pristine.js';

// Own file so the module-level flag starts untouched. The update flow relies on this hook.
test('registering a back consumer marks the session as touched', () => {
	expect(isPristine()).toBe(true);
	const stack = createBackStack({ push() {}, back() {}, schedule: () => () => {} });
	stack.push({ onBack: () => {} });
	expect(isPristine()).toBe(false);
});
