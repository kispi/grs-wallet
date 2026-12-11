import { beforeEach, expect, test } from 'vitest';
import { createBackStack, type BackStack } from '#lib/backStack.js';

/**
 * A tiny browser: `idx` is the position in the session history (0 = the page itself, 1 = the layer entry),
 * `top` the last entry. pushState truncates forward entries and fires no popstate; history.back() only queues
 * a traversal, delivered by `deliverPop()`; the user's Back/Forward fire popstate at once.
 */
let idx: number;
let top: number;
let pushes: number;
let traversals: number[]; // queued history.back() targets
let timers: { fn: () => void; cancelled: boolean }[];
let log: string[];
let s: BackStack;

const at = () => (idx < 0 ? 'left' : idx === 0 ? 'base' : 'layer');

function deliverPop() {
	const t = traversals.shift();
	if (t === undefined) throw new Error('no traversal in flight');
	idx = t;
	s.pop();
}
function flushTimers() {
	const run = timers;
	timers = [];
	for (const t of run) if (!t.cancelled) t.fn();
}
/** Runs timers and delivers queued traversals until nothing is left. */
function settle() {
	for (let i = 0; i < 20 && (timers.length > 0 || traversals.length > 0); i++) {
		flushTimers();
		while (traversals.length > 0) deliverPop();
	}
}
function userBack() {
	if (idx <= 0) {
		idx = -1; // would leave the site
		return;
	}
	idx -= 1;
	s.pop();
}
function userForward() {
	if (idx < 0 || idx >= top) return;
	idx += 1;
	s.pop();
}

/** A consumer that records its Back presses. `mode`: 'stay' keeps it registered, 'leave' removes it, 'refuse' returns false. */
function add(name: string, mode: 'stay' | 'leave' | 'refuse' = 'stay') {
	const handle = {
		off: () => {},
		presses: 0
	};
	handle.off = s.push({
		onBack: () => {
			handle.presses += 1;
			log.push(`onBack:${name}`);
			if (mode === 'leave') handle.off();
			if (mode === 'refuse') return false;
		}
	});
	return handle;
}

beforeEach(() => {
	idx = 0;
	top = 0;
	pushes = 0;
	traversals = [];
	timers = [];
	log = [];
	s = createBackStack({
		push: () => {
			pushes += 1;
			idx += 1;
			top = idx;
		},
		back: () => traversals.push(idx - 1),
		schedule: (fn) => {
			const t = { fn, cancelled: false };
			timers.push(t);
			return () => (t.cancelled = true);
		}
	});
});

test('the first consumer adds one entry, more share it', () => {
	add('a');
	add('b');
	expect([pushes, at()]).toEqual([1, 'layer']);
});

test('nothing registered: Back at the root leaves the site and the stack does not interfere', () => {
	userBack();
	settle();
	expect([at(), pushes, log]).toEqual(['left', 0, []]);
});

test('Back runs the top consumer only and the entry is back for the rest', () => {
	const a = add('a');
	add('b', 'leave');
	userBack();
	settle();
	expect(log).toEqual(['onBack:b']);
	expect(a.presses).toBe(0);
	expect(at()).toBe('layer');
	userBack(); // now a gets it
	settle();
	expect(a.presses).toBe(1);
});

test('a flow step that stays registered keeps the entry through repeated Back', () => {
	const step = add('step');
	for (let i = 0; i < 3; i++) {
		userBack();
		settle();
		expect(at()).toBe('layer');
	}
	expect(step.presses).toBe(3);
});

test('the last consumer closed through Back leaves the app on the base entry with no extra history.back()', () => {
	add('a', 'leave');
	userBack();
	settle();
	expect([at(), log]).toEqual(['base', ['onBack:a']]);
	userBack(); // nothing is open: this Back leaves the site
	expect(at()).toBe('left');
});

test('the last consumer leaving through the UI removes the entry with exactly one back', () => {
	const a = add('a');
	a.off();
	expect(at()).toBe('layer'); // deferred
	settle();
	expect([at(), traversals.length]).toEqual(['base', 0]);
	userBack();
	expect(at()).toBe('left'); // one Back from the page leaves
});

test('disposing twice does nothing the second time', () => {
	const a = add('a');
	const b = add('b');
	b.off();
	b.off();
	a.off();
	settle();
	expect(at()).toBe('base');
});

test('leave then join in one tick (password sheet, then its retry) keeps the entry', () => {
	add('a').off();
	const b = add('b');
	settle();
	expect([pushes, at()]).toEqual([1, 'layer']);
	userBack();
	expect(b.presses).toBe(1);
});

test('UI close racing Back: the consumer is not run and no second back is issued', () => {
	const a = add('a');
	a.off(); // back scheduled
	userBack(); // the user got there first
	settle();
	expect([a.presses, at()]).toEqual([0, 'base']);
});

test('a refusing top consumer stays, the entry comes back, and nothing below it runs', () => {
	const below = add('below');
	const locked = add('locked', 'refuse');
	userBack();
	expect(at()).toBe('layer'); // re-pushed at once, no timer needed
	userBack();
	expect(at()).toBe('layer');
	settle();
	expect([locked.presses, below.presses]).toEqual([2, 0]);
	locked.off();
	userBack();
	expect(below.presses).toBe(1);
});

test('a step consumer inside a sheet steps back first and the sheet closes on the next Back', () => {
	const sheet = add('sheet', 'leave');
	const step = add('step', 'leave');
	userBack();
	settle();
	expect([step.presses, sheet.presses, at()]).toEqual([1, 0, 'layer']);
	userBack();
	settle();
	expect([sheet.presses, at()]).toEqual([1, 'base']);
});

test('a modal stacked above a sheet step goes first; the step and the sheet follow', () => {
	add('sheet', 'leave');
	add('step', 'leave');
	add('password', 'leave');
	for (let i = 0; i < 3; i++) {
		userBack();
		settle();
	}
	expect(log).toEqual(['onBack:password', 'onBack:step', 'onBack:sheet']);
	expect(at()).toBe('base');
});

test('a consumer that only leaves a tick after its Back (effect cleanup) is handled by the recheck', () => {
	let off = () => {};
	off = s.push({ onBack: () => void timers.push({ fn: () => off(), cancelled: false }) });
	userBack();
	expect(at()).toBe('base'); // not re-pushed yet: the UI has not updated
	settle();
	expect(at()).toBe('base'); // it left, so nobody needs an entry
	expect(pushes).toBe(1);
});

test('a consumer that stays after its Back gets the entry back one tick later', () => {
	add('flow');
	userBack();
	expect(at()).toBe('base');
	settle();
	expect(at()).toBe('layer');
});

test('Forward onto the leftover entry after Back closed everything changes nothing', () => {
	add('sheet', 'leave');
	userBack();
	settle();
	userForward();
	settle();
	expect([log, s.size]).toEqual([['onBack:sheet'], 0]);
	// The next Back goes to the page and the one after leaves: nothing was resurrected.
	userBack();
	settle();
	expect(at()).toBe('base');
	userBack();
	expect(at()).toBe('left');
});

test('a consumer registered after Forward-onto-leftover pushes on top of the leftover', () => {
	add('a', 'leave');
	userBack();
	settle();
	userForward();
	add('b');
	expect([at(), idx, top]).toEqual(['layer', 2, 2]);
});

test('Forward after the whole app stepped back never runs a consumer', () => {
	const flow = add('flow', 'leave');
	userBack();
	settle();
	userForward();
	settle();
	expect(flow.presses).toBe(1);
});

test('registering while our own back() is in flight waits for its pop (no push mid-traversal)', () => {
	add('a').off();
	flushTimers(); // history.back() was called, its popstate has not arrived
	expect(traversals).toHaveLength(1);
	const b = add('b');
	expect(pushes).toBe(1); // no pushState yet
	deliverPop(); // our own pop
	expect([pushes, at(), b.presses]).toEqual([2, 'layer', 0]);
	userBack(); // a user Back now reaches b
	expect(b.presses).toBe(1);
});

test('a consumer that joins and leaves while our back() is in flight causes no push', () => {
	add('a').off();
	flushTimers();
	add('b').off();
	deliverPop();
	settle();
	expect([pushes, at()]).toEqual([1, 'base']);
});

test('reopening after a completed back pushes a fresh entry', () => {
	add('a').off();
	settle();
	add('b');
	expect([pushes, at()]).toEqual([2, 'layer']);
});

test('a navigation while a back is scheduled cancels it and drops the entry bookkeeping', () => {
	add('a').off();
	s.navigating();
	s.navigated();
	settle();
	expect(traversals).toEqual([]);
	expect(s.size).toBe(0);
});

test('a navigation with consumers registered re-pushes once and a later close backs once', () => {
	const a = add('a');
	s.navigating();
	s.navigated();
	expect(pushes).toBe(2);
	a.off();
	settle();
	expect(at()).toBe('layer'); // the first entry stays behind the new page; only the new one is removed
	expect(pushes).toBe(2);
});

test('Back after a navigation with a consumer registered runs it', () => {
	const a = add('a');
	s.navigating();
	s.navigated();
	userBack();
	expect(a.presses).toBe(1);
});

test('navigated() does not forget a back() that is still in flight', () => {
	add('a').off();
	flushTimers(); // back() issued, its pop pending
	s.navigating();
	s.navigated();
	const b = add('b'); // must still wait for the pending pop
	expect(pushes).toBe(1);
	deliverPop();
	expect([pushes, at(), b.presses]).toEqual([2, 'layer', 0]);
	userBack();
	expect(b.presses).toBe(1);
});

test('a navigation starting while a back is scheduled cancels it before it can fire', () => {
	add('a').off();
	s.navigating();
	settle();
	expect(traversals).toEqual([]);
	s.navigated();
	settle();
	expect([traversals.length, s.size]).toEqual([0, 0]);
});

test('the same navigation reported twice (afterNavigate and complete) pushes once', () => {
	add('a');
	s.navigating();
	s.navigated();
	s.navigated();
	expect(pushes).toBe(2);
});

test('a consumer registered mid-navigation waits until the navigation ends', () => {
	s.navigating();
	const a = add('a');
	expect(pushes).toBe(0);
	s.navigated();
	expect([pushes, at()]).toEqual([1, 'layer']);
	userBack();
	expect(a.presses).toBe(1);
});

test('a consumer that comes and goes mid-navigation causes no push and no back', () => {
	s.navigating();
	add('a').off();
	s.navigated();
	settle();
	expect([pushes, traversals.length]).toEqual([0, 0]);
});
