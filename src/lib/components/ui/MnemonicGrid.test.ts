import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./MnemonicGrid.svelte', import.meta.url), 'utf8');

describe('MnemonicGrid source', () => {
	it('never truncates a recovery word', () => {
		for (const banned of ['truncate', 'text-ellipsis', 'line-clamp', 'overflow-hidden']) {
			expect(source, banned).not.toContain(banned);
		}
	});

	it('uses two columns on narrow phones, three from 420px, four from 640px', () => {
		expect(source).toContain('grid-cols-2');
		expect(source).toContain('min-[420px]:grid-cols-3');
		expect(source).toContain('min-[640px]:grid-cols-4');
	});
});
