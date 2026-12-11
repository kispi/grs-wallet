import { beforeEach, expect, test } from 'vitest';
import { DRAG_CLOSE_PX, mayDismiss, modal, shouldCloseSheet } from '#lib/modal.svelte.js';

// Stand-in component: the stack only stores it, nothing renders in the node test environment.
const Dummy = (() => {}) as never;

beforeEach(() => {
	for (const m of [...modal.stack]) m.resolve(undefined);
});

test('show stacks the modal and resolve settles the promise and removes it', async () => {
	const p = modal.show<string>(Dummy, { a: 1 });
	expect(modal.stack).toHaveLength(1);
	expect(modal.stack[0].props).toEqual({ a: 1 });
	expect(modal.stack[0].component).toBe(Dummy);
	modal.stack[0].resolve('done');
	await expect(p).resolves.toBe('done');
	expect(modal.stack).toHaveLength(0);
});

test('closing without a value resolves undefined', async () => {
	const p = modal.show(Dummy);
	modal.close(modal.stack[0].id);
	await expect(p).resolves.toBeUndefined();
});

test('with two modals, close only closes the one named', async () => {
	const first = modal.show(Dummy);
	const second = modal.show(Dummy);
	const [a, b] = modal.stack.map((m) => m.id);
	expect(a).not.toBe(b);
	modal.close(a);
	expect(modal.stack.map((m) => m.id)).toEqual([b]);
	await expect(first).resolves.toBeUndefined();
	let secondSettled = false;
	void second.then(() => (secondSettled = true));
	await Promise.resolve();
	expect(secondSettled).toBe(false);
	modal.close(b);
	await expect(second).resolves.toBeUndefined();
});

test('resolving twice or closing an unknown id is harmless', async () => {
	const p = modal.show<number>(Dummy);
	const entry = modal.stack[0];
	entry.resolve(1);
	entry.resolve(2);
	modal.close('nope');
	await expect(p).resolves.toBe(1);
});

test('options are kept on the stack entry', () => {
	void modal.show(Dummy, {}, { preventCloseOnClickBackdrop: true });
	expect(modal.stack[0].options).toEqual({ preventCloseOnClickBackdrop: true });
});

test('confirm is true only for a literal true', async () => {
	for (const [value, expected] of [
		[true, true],
		[false, false],
		[undefined, false],
		['true', false],
		[1, false],
		[{}, false]
	] as const) {
		const p = modal.confirm({ title: 't' });
		modal.stack[0].resolve(value);
		await expect(p).resolves.toBe(expected);
	}
});

test('confirm passes its options to the modal as props', () => {
	void modal.confirm({ title: 'T', message: 'M', danger: true });
	expect(modal.stack[0].props).toMatchObject({ title: 'T', message: 'M', danger: true });
});

test('password is the string, or null for anything else', async () => {
	for (const [value, expected] of [
		['secret', 'secret'],
		['', ''],
		[undefined, null],
		[null, null],
		[true, null],
		[42, null]
	] as const) {
		const p = modal.password();
		modal.stack[0].resolve(value);
		await expect(p).resolves.toBe(expected);
	}
});

test('password is not dismissed by a backdrop click', () => {
	void modal.password({ title: 'Unlock' });
	expect(modal.stack[0].options.preventCloseOnClickBackdrop).toBe(true);
});

test('alert accepts a string or an object and resolves void', async () => {
	const a = modal.alert('hello');
	expect(modal.stack[0].props).toMatchObject({ message: 'hello' });
	modal.stack[0].resolve(undefined);
	await expect(a).resolves.toBeUndefined();
	const b = modal.alert({ title: 'T', message: 'm' });
	expect(modal.stack[0].props).toMatchObject({ title: 'T', message: 'm' });
	modal.stack[0].resolve(true);
	await expect(b).resolves.toBeUndefined();
});

test('a sheet closes only when dragged past 80px, and never for prevent-close modals', () => {
	expect(DRAG_CLOSE_PX).toBe(80);
	expect(shouldCloseSheet(79, {})).toBe(false);
	expect(shouldCloseSheet(80, {})).toBe(false);
	expect(shouldCloseSheet(81, {})).toBe(true);
	expect(shouldCloseSheet(500, { preventCloseOnClickBackdrop: true })).toBe(false);
});

test('setLocked flips the flag of the named modal only', () => {
	void modal.show(Dummy);
	void modal.show(Dummy);
	const [a, b] = modal.stack;
	expect(a.locked).toBe(false);
	modal.setLocked(b.id, true);
	expect(modal.stack.map((m) => m.locked)).toEqual([false, true]);
	modal.setLocked(b.id, false);
	expect(modal.stack[1].locked).toBe(false);
	modal.setLocked('missing', true); // unknown id: nothing happens
});

test('a locked modal ignores every user dismissal; unlocked follows the options', () => {
	const open = { locked: false, options: {} };
	const noBackdrop = { locked: false, options: { preventCloseOnClickBackdrop: true } };
	const noEscape = { locked: false, options: { preventCloseOnEscape: true } };
	const locked = { locked: true, options: {} };
	for (const via of ['backdrop', 'escape', 'drag', 'back'] as const) {
		expect(mayDismiss(via, open), `open ${via}`).toBe(true);
		expect(mayDismiss(via, locked), `locked ${via}`).toBe(false);
	}
	expect(mayDismiss('backdrop', noBackdrop)).toBe(false);
	expect(mayDismiss('drag', noBackdrop)).toBe(false);
	expect(mayDismiss('escape', noBackdrop)).toBe(true);
	expect(mayDismiss('back', noBackdrop)).toBe(true);
	expect(mayDismiss('escape', noEscape)).toBe(false);
	expect(mayDismiss('backdrop', noEscape)).toBe(true);
});

test('a sheet that may only be closed by its own button also ignores Back (the recovery words)', () => {
	const explicitOnly = { locked: false, options: { preventCloseOnClickBackdrop: true, preventCloseOnEscape: true } };
	expect(mayDismiss('back', explicitOnly)).toBe(false);
	expect(mayDismiss('escape', explicitOnly)).toBe(false);
	expect(mayDismiss('backdrop', explicitOnly)).toBe(false);
	expect(mayDismiss('back', { locked: false, options: { preventCloseOnEscape: true } })).toBe(false);
});

test('closeAll settles every modal, locked ones included, and empties the stack', async () => {
	const a = modal.show(Dummy);
	const b = modal.show(Dummy);
	modal.setLocked(modal.stack[1].id, true);
	modal.closeAll();
	expect(modal.stack).toHaveLength(0);
	await expect(a).resolves.toBeUndefined();
	await expect(b).resolves.toBeUndefined();
});

test('a locked sheet is not closed by a long drag', () => {
	expect(shouldCloseSheet(DRAG_CLOSE_PX + 1, { locked: true, options: {} })).toBe(false);
	expect(shouldCloseSheet(DRAG_CLOSE_PX + 1, { locked: false, options: {} })).toBe(true);
});

test('the component itself can still close a locked modal', async () => {
	const p = modal.show(Dummy);
	modal.setLocked(modal.stack[0].id, true);
	modal.stack[0].resolve('done');
	await expect(p).resolves.toBe('done');
});
