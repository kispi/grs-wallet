import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { toast } from '#lib/toast.svelte.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	for (const t of [...toast.items]) toast.dismiss(t.id);
	vi.useRealTimers();
});

test('each type adds an item with its type and returns the id', () => {
	const ids = [toast.success('a'), toast.error('b'), toast.info('c'), toast.warning('d')];
	expect(toast.items.map((t) => [t.id, t.type, t.text])).toEqual([
		[ids[0], 'success', 'a'],
		[ids[1], 'error', 'b'],
		[ids[2], 'info', 'c'],
		[ids[3], 'warning', 'd']
	]);
	expect(new Set(ids).size).toBe(4);
});

test('an item disappears after 3 seconds, not before', () => {
	toast.info('bye');
	vi.advanceTimersByTime(2999);
	expect(toast.items).toHaveLength(1);
	vi.advanceTimersByTime(1);
	expect(toast.items).toHaveLength(0);
});

test('an error stays for 8 seconds, the others for 3', () => {
	toast.error('bad');
	toast.success('ok');
	vi.advanceTimersByTime(3000);
	expect(toast.items.map((t) => t.type)).toEqual(['error']);
	vi.advanceTimersByTime(4999);
	expect(toast.items).toHaveLength(1);
	vi.advanceTimersByTime(1);
	expect(toast.items).toHaveLength(0);
});

test('dismiss removes one item early and its timer is harmless later', () => {
	const a = toast.info('a');
	toast.info('b');
	toast.dismiss(a);
	expect(toast.items.map((t) => t.text)).toEqual(['b']);
	vi.advanceTimersByTime(3000);
	expect(toast.items).toHaveLength(0);
});
