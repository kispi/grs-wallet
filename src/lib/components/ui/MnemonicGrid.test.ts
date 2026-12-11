import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./MnemonicGrid.svelte', import.meta.url), 'utf8');

describe('MnemonicGrid source', () => {
	it('never truncates or wraps a recovery word', () => {
		for (const banned of ['truncate', 'text-ellipsis', 'line-clamp', 'overflow-hidden', 'break-all', 'break-words']) {
			expect(source, banned).not.toContain(banned);
		}
		expect(source).toContain('whitespace-nowrap');
	});

	it('sizes columns from the grid box (auto-fill), not from viewport breakpoints', () => {
		expect(source).toContain('auto-fill');
		expect(source).not.toMatch(/min-\[\d+px\]:grid-cols/);
	});
});
