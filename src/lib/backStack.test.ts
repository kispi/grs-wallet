import { beforeEach, expect, test } from 'vitest';
import { createBackStack, type BackConsumer, type BackStack } from '#lib/backStack.js';

let calls: string[];
let queue: { fn: () => void; cancelled: boolean }[];
let s: BackStack;

/** Runs every scheduled callback that was not cancelled. */
function flush() {
	const run = queue;
	queue = [];
	for (const t of run) if (!t.cancelled) t.fn();
}

/** A consumer that records its Back presses; `answer` is what it returns. */
function consumer(name: string, answer: () => boolean | void = () => {}): BackConsumer {
	return { onBack: () => (calls.push(`onBack:${name}`), answer()) };
}

beforeEach(() => {
	calls = [];
	queue = [];
	s = createBackStack({
		push: () => calls.push('push'),
		back: () => calls.push('back'),
		schedule: (fn) => {
			const t = { fn, cancelled: false };
			queue.push(t);
			return () => (t.cancelled = true);
		}
	});
});

test('the first consumer pushes one entry, more share it', () => {
	s.push(consumer('a'));
	s.push(consumer('b'));
	expect(calls).toEqual(['push']);
});

test('no consumer means no entry: Back at the root is left to the browser', () => {
	s.pop();
	flush();
	expect(calls).toEqual([]);
});

test('Back runs the top consumer only, then the entry is pushed again for the rest', () => {
	s.push(consumer('a'));
	s.push(consumer('b'));
	s.pop();
	flush();
	expect(calls).toEqual(['push', 'onBack:b', 'push']);
});

test('a consumer that stays after stepping back (a flow step) keeps the entry', () => {
	s.push(consumer('flow'));
	s.pop();
	flush(); // the entry is pushed again once the UI has updated
	s.pop(); // ...and popped again by the next Back
	flush();
	expect(calls).toEqual(['push', 'onBack:flow', 'push', 'onBack:flow', 'push']);
});

test('a consumer that leaves during Back: the survivor gets a new entry, the last one does not', () => {
	let offB = () => {};
	s.push(consumer('a'));
	offB = s.push(consumer('b', () => offB()));
	s.pop();
	expect(calls).toEqual(['push', 'onBack:b', 'push']); // b left synchronously, a keeps a fresh entry
	offB = () => {};
	const offA = s.push(consumer('c'));
	offA();
	flush();
	expect(calls).toEqual(['push', 'onBack:b', 'push']);
});

test('the last consumer closed through Back leaves no entry and no back()', () => {
	let off = () => {};
	off = s.push(consumer('a', () => off()));
	s.pop();
	flush();
	expect(calls).toEqual(['push', 'onBack:a']);
	s.pop();
	expect(calls).toEqual(['push', 'onBack:a']);
});

test('the last consumer leaving through the UI issues exactly one deferred back, and its pop is ignored', () => {
	const off = s.push(consumer('a'));
	off();
	expect(calls).toEqual(['push']);
	flush();
	expect(calls).toEqual(['push', 'back']);
	s.pop(); // our own back
	s.pop(); // nothing left to handle
	expect(calls).toEqual(['push', 'back']);
});

test('the disposer is idempotent', () => {
	const off = s.push(consumer('a'));
	off();
	off();
	flush();
	expect(calls).toEqual(['push', 'back']);
});

test('leave then join in one tick (password sheet, then its retry) keeps the entry', () => {
	const off = s.push(consumer('a'));
	off();
	s.push(consumer('b'));
	flush();
	expect(calls).toEqual(['push']);
	s.pop();
	expect(calls).toContain('onBack:b');
});

test('UI close racing Back: no second back and the consumer is not run', () => {
	const off = s.push(consumer('a'));
	off(); // back scheduled
	s.pop(); // the user pressed Back first
	flush();
	expect(calls).toEqual(['push']);
});

test('a locked top consumer refuses: it stays, the entry is pushed again, nothing else runs', () => {
	s.push(consumer('below'));
	s.push(consumer('send', () => false));
	s.pop();
	expect(calls).toEqual(['push', 'onBack:send', 'push']);
	s.pop(); // the next Back is again a Back press
	expect(calls).toEqual(['push', 'onBack:send', 'push', 'onBack:send', 'push']);
	flush();
	expect(calls.filter((c) => c === 'back')).toEqual([]);
});

test('a refusal never calls the consumer below it', () => {
	s.push(consumer('sheet'));
	s.push(consumer('step', () => false));
	s.pop();
	expect(calls).not.toContain('onBack:sheet');
});

test('a step consumer inside a sheet steps back first, the sheet closes on the next Back', () => {
	let offSheet = () => {};
	let stepped = true;
	offSheet = s.push(consumer('sheet', () => offSheet()));
	const offStep = s.push(consumer('step', () => ((stepped = false), offStep())));
	s.pop(); // confirm -> amount
	expect(stepped).toBe(false);
	s.pop(); // closes the sheet
	flush();
	expect(calls).toEqual(['push', 'onBack:step', 'push', 'onBack:sheet']);
});

test('a step back inside a modal while another modal is stacked above: the top one goes first', () => {
	let offTop = () => {};
	s.push(consumer('sheet'));
	s.push(consumer('step'));
	offTop = s.push(consumer('password', () => offTop()));
	s.pop();
	expect(calls.filter((c) => c.startsWith('onBack'))).toEqual(['onBack:password']);
	s.pop();
	expect(calls.filter((c) => c.startsWith('onBack'))).toEqual(['onBack:password', 'onBack:step']);
});

test('a consumer that leaves a tick after Back (effect cleanup) is picked up by the recheck', () => {
	s.push(consumer('only')); // stays registered, like a flow step
	s.pop();
	expect(calls).toEqual(['push', 'onBack:only']); // not pushed yet
	flush();
	expect(calls).toEqual(['push', 'onBack:only', 'push']);
});

test('a consumer that leaves in the recheck tick and was the last pushes nothing more', () => {
	let off = () => {};
	off = s.push(consumer('a', () => void queue.push({ fn: () => off(), cancelled: false })));
	s.pop();
	flush();
	flush();
	expect(calls.filter((c) => c === 'push')).toHaveLength(1);
});

test('Forward onto the leftover entry is ignored and nothing re-opens', () => {
	let off = () => {};
	off = s.push(consumer('sheet', () => off()));
	s.pop(); // Back closed the sheet
	flush();
	s.pop(); // Forward lands on the old entry: a pop with no layer
	flush();
	expect(calls).toEqual(['push', 'onBack:sheet']);
	expect(s.size).toBe(0);
});

test('a new consumer after Forward-onto-ghost pushes a fresh entry (truncating the forward one)', () => {
	let off = () => {};
	off = s.push(consumer('a', () => off()));
	s.pop();
	s.pop();
	s.push(consumer('b'));
	expect(calls).toEqual(['push', 'onBack:a', 'push']);
});

test('reopening after a completed back pushes a fresh entry', () => {
	s.push(consumer('a'))();
	flush();
	s.pop();
	s.push(consumer('b'));
	expect(calls).toEqual(['push', 'back', 'push']);
});

test('a navigation while a back is scheduled cancels it', () => {
	s.push(consumer('a'))();
	s.navigating();
	s.navigated();
	flush();
	expect(calls).toEqual(['push']);
});

test('a navigation with consumers still registered re-pushes once and a later close backs once', () => {
	const off = s.push(consumer('a'));
	s.navigating();
	s.navigated();
	expect(calls).toEqual(['push', 'push']);
	off();
	flush();
	expect(calls).toEqual(['push', 'push', 'back']);
});

test('Back after a navigation with a consumer registered runs it', () => {
	s.push(consumer('a'));
	s.navigating();
	s.navigated();
	s.pop();
	expect(calls).toContain('onBack:a');
});

test('a navigation leaves pending pops from our own back untouched', () => {
	s.push(consumer('a'))();
	flush(); // back() issued, pop still to come
	s.navigating();
	s.navigated();
	s.pop();
	expect(calls).toEqual(['push', 'back']);
});

test('a navigation starting while a back is scheduled cancels it before it can fire', () => {
	s.push(consumer('a'))();
	s.navigating();
	flush();
	expect(calls).toEqual(['push']);
	s.navigated();
	flush();
	expect(calls).toEqual(['push']);
});

test('navigating and navigated are idempotent together', () => {
	s.push(consumer('a'));
	s.navigating();
	s.navigating();
	s.navigated();
	s.navigated();
	expect(calls).toEqual(['push', 'push']);
});

test('a consumer registered mid-navigation does not push until the navigation ends', () => {
	s.navigating();
	s.push(consumer('a'));
	expect(calls).toEqual([]);
	s.navigated();
	expect(calls).toEqual(['push']);
	s.pop();
	expect(calls).toContain('onBack:a');
});

test('a consumer that comes and goes mid-navigation causes no push and no back', () => {
	s.navigating();
	s.push(consumer('a'))();
	s.navigated();
	flush();
	expect(calls).toEqual([]);
});

test('Back during a navigation with a layer already dropped is ignored', () => {
	s.push(consumer('a'));
	s.navigating();
	s.pop();
	expect(calls).toEqual(['push']);
});
