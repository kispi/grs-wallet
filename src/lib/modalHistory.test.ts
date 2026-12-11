import { beforeEach, expect, test } from 'vitest';
import { createModalHistory, type ModalHistory } from '#lib/modalHistory.js';

let calls: string[];
let queue: { fn: () => void; cancelled: boolean }[];
let h: ModalHistory;

/** Runs every scheduled callback that was not cancelled. */
function flush() {
	const run = queue;
	queue = [];
	for (const t of run) if (!t.cancelled) t.fn();
}

beforeEach(() => {
	calls = [];
	queue = [];
	h = createModalHistory({
		push: () => calls.push('push'),
		back: () => calls.push('back'),
		schedule: (fn) => {
			const t = { fn, cancelled: false };
			queue.push(t);
			return () => (t.cancelled = true);
		}
	});
});

test('opening the first modal pushes one entry', () => {
	h.onStackChange(1);
	expect(calls).toEqual(['push']);
});

test('open then user Back closes the top and clears the layer', () => {
	h.onStackChange(1);
	expect(h.onPop()).toBe('close-top');
	h.onStackChange(0);
	flush();
	expect(calls).toEqual(['push']); // no back: the entry is already gone
	expect(h.onPop()).toBe('ignore');
});

test('open then close issues exactly one back, and its pop is ignored', () => {
	h.onStackChange(1);
	h.onStackChange(0);
	expect(calls).toEqual(['push']); // back is deferred
	flush();
	expect(calls).toEqual(['push', 'back']);
	expect(h.onPop()).toBe('ignore');
	expect(h.onPop()).toBe('ignore'); // nothing left to close either
});

test('close then immediately open (password then confirm) keeps the entry', () => {
	h.onStackChange(1);
	h.onStackChange(0);
	h.onStackChange(1);
	flush();
	expect(calls).toEqual(['push']);
	expect(h.onPop()).toBe('close-top');
});

test('two stacked: user Back closes the top only and the survivor re-pushes', () => {
	h.onStackChange(1);
	h.onStackChange(2);
	expect(calls).toEqual(['push']);
	expect(h.onPop()).toBe('close-top');
	h.onStackChange(1);
	expect(calls).toEqual(['push', 'push']);
	expect(h.onPop()).toBe('close-top');
	h.onStackChange(0);
	flush();
	expect(calls).toEqual(['push', 'push']);
});

test('a stack closed programmatically ends with exactly one back, whatever the close order', () => {
	// The layer only sees the size, so top-first and bottom-first look the same.
	h.onStackChange(1);
	h.onStackChange(2);
	h.onStackChange(1);
	h.onStackChange(0);
	flush();
	expect(calls).toEqual(['push', 'back']);
});

test('user Back racing a scheduled back does not go back twice', () => {
	h.onStackChange(1);
	h.onStackChange(0); // back scheduled
	expect(h.onPop()).toBe('close-top'); // user pressed Back first
	flush();
	expect(calls).toEqual(['push']);
	expect(h.onPop()).toBe('ignore');
});

test('a pop with no layer is ignored', () => {
	expect(h.onPop()).toBe('ignore');
});

test('reopening after a completed back pushes a fresh entry', () => {
	h.onStackChange(1);
	h.onStackChange(0);
	flush();
	expect(h.onPop()).toBe('ignore');
	h.onStackChange(1);
	expect(calls).toEqual(['push', 'back', 'push']);
});

test('a navigation while a back is scheduled cancels it', () => {
	h.onStackChange(1);
	h.onStackChange(0);
	h.onNavigated();
	flush();
	expect(calls).toEqual(['push']);
	expect(h.onPop()).toBe('ignore');
});

test('a navigation with a modal still open re-pushes once and a later close backs once', () => {
	h.onStackChange(1);
	h.onNavigated();
	h.onStackChange(1);
	expect(calls).toEqual(['push', 'push']);
	h.onStackChange(0);
	flush();
	expect(calls).toEqual(['push', 'push', 'back']);
});

test('a navigation without a layer is a no-op', () => {
	h.onNavigated();
	h.onStackChange(1);
	expect(calls).toEqual(['push']);
});

test('user Back after a navigation with a modal open closes the top modal', () => {
	h.onStackChange(1);
	h.onNavigated();
	h.onStackChange(1);
	expect(h.onPop()).toBe('close-top');
});

test('a navigation leaves pending pops from our own back untouched', () => {
	h.onStackChange(1);
	h.onStackChange(0);
	flush(); // back() issued, pop still to come
	h.onNavigated();
	expect(h.onPop()).toBe('ignore');
});

test('a navigation starting while a back is scheduled cancels it before it can fire', () => {
	h.onStackChange(1);
	h.onStackChange(0);
	h.onNavigating();
	flush();
	expect(calls).toEqual(['push']);
	h.onNavigated();
	h.onStackChange(0);
	flush();
	expect(calls).toEqual(['push']);
	expect(h.onPop()).toBe('ignore');
});

test('onNavigating and onNavigated are idempotent together', () => {
	h.onStackChange(1);
	h.onNavigating();
	h.onNavigating();
	h.onNavigated();
	h.onNavigated();
	h.onStackChange(1);
	expect(calls).toEqual(['push', 'push']);
});

test('a modal opened mid-navigation does not push until the navigation ends', () => {
	h.onNavigating();
	h.onStackChange(1);
	expect(calls).toEqual([]);
	h.onNavigated();
	h.onStackChange(1);
	expect(calls).toEqual(['push']);
	expect(h.onPop()).toBe('close-top');
});

test('a modal that opens and closes mid-navigation causes no push and no back', () => {
	h.onNavigating();
	h.onStackChange(1);
	h.onStackChange(0);
	h.onNavigated();
	h.onStackChange(0);
	flush();
	expect(calls).toEqual([]);
});

test('Back on a locked modal: the provider keeps it and the layer entry is pushed again', () => {
	h.onStackChange(1);
	expect(h.onPop()).toBe('close-top'); // the provider decides the top is locked and does not close it
	h.onStackChange(1); // ...so it re-syncs with the unchanged stack
	expect(calls).toEqual(['push', 'push']);
	expect(h.onPop()).toBe('close-top'); // the next Back is again a Back press, not ignored
	h.onStackChange(0);
	flush();
	expect(calls).toEqual(['push', 'push']); // no stray history.back() once it closes for real
});
