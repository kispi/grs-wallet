import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AUTO_WINDOW_MS, RELOAD_FALLBACK_MS, UpdateFlow } from '#lib/updateFlow.js';

let post: ReturnType<typeof vi.fn<() => void>>;
let reload: ReturnType<typeof vi.fn<() => void>>;
let flow: UpdateFlow;
let pristine: boolean;
let locked: boolean;
let marked: Set<string>;

beforeEach(() => {
	vi.useFakeTimers();
	post = vi.fn<() => void>();
	reload = vi.fn<() => void>();
	pristine = true;
	locked = false;
	marked = new Set();
	flow = new UpdateFlow({
		post,
		reload,
		pristine: () => pristine,
		locked: () => locked,
		marker: { has: (key) => marked.has(key), set: (key) => void marked.add(key) }
	});
	flow.start();
});
afterEach(() => vi.useRealTimers());

// Mid-session helper: the start window has closed and the person has done something.
function midSession() {
	vi.advanceTimersByTime(AUTO_WINDOW_MS);
	pristine = false;
}

test('normal path: Reload posts once, reloads on controllerchange, timer cleared', () => {
	midSession();
	flow.installed('v2');
	flow.press();
	expect(flow.state).toBe('reloading');
	expect(post).toHaveBeenCalledTimes(1);
	flow.controllerChanged();
	expect(reload).toHaveBeenCalledTimes(1);
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 2);
	expect(reload).toHaveBeenCalledTimes(1);
});

test('foreign controllerchange then Reload reloads immediately without posting', () => {
	midSession();
	flow.installed('v2');
	flow.controllerChanged();
	expect(flow.state).toBe('ready');
	expect(reload).not.toHaveBeenCalled();
	flow.press();
	expect(post).not.toHaveBeenCalled();
	expect(reload).toHaveBeenCalledTimes(1);
});

test('no controllerchange within 3 s reloads once and does not loop', () => {
	midSession();
	flow.installed('v2');
	flow.press();
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS - 1);
	expect(reload).not.toHaveBeenCalled();
	vi.advanceTimersByTime(1);
	expect(reload).toHaveBeenCalledTimes(1);
	flow.controllerChanged();
	flow.press();
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 3);
	expect(reload).toHaveBeenCalledTimes(1);
});

test('presses are ignored while idle or already reloading', () => {
	flow.press();
	expect(post).not.toHaveBeenCalled();
	midSession();
	flow.installed('v2');
	flow.press();
	flow.press();
	expect(post).toHaveBeenCalledTimes(1);
});

test('waiting at start in a pristine session: activates and reloads once, no banner', () => {
	flow.installed('v2');
	expect(flow.state).toBe('idle');
	expect(post).toHaveBeenCalledTimes(1);
	expect(marked.has('v2')).toBe(true);
	expect(reload).not.toHaveBeenCalled();
	flow.controllerChanged();
	expect(reload).toHaveBeenCalledTimes(1);
	expect(flow.state).toBe('idle');
	flow.controllerChanged();
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 2);
	expect(reload).toHaveBeenCalledTimes(1);
	expect(post).toHaveBeenCalledTimes(1);
});

test('waiting at start but already auto-reloaded for this version: banner only', () => {
	marked.add('v2');
	flow.installed('v2');
	expect(flow.state).toBe('ready');
	expect(post).not.toHaveBeenCalled();
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 2);
	expect(reload).not.toHaveBeenCalled();
});

test('a different version than the marked one is still applied automatically', () => {
	marked.add('v1');
	flow.installed('v2');
	expect(post).toHaveBeenCalledTimes(1);
});

test('installs a few seconds after start while still pristine: applied automatically', () => {
	vi.advanceTimersByTime(AUTO_WINDOW_MS - 1);
	flow.installed('v2');
	expect(post).toHaveBeenCalledTimes(1);
	flow.controllerChanged();
	expect(reload).toHaveBeenCalledTimes(1);
});

test('arrives mid-session (not pristine): banner, never reloads on its own', () => {
	midSession();
	flow.installed('v2');
	expect(flow.state).toBe('ready');
	expect(post).not.toHaveBeenCalled();
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 2);
	expect(reload).not.toHaveBeenCalled();
});

test('arrives after the start window even if still pristine: banner', () => {
	vi.advanceTimersByTime(AUTO_WINDOW_MS);
	flow.installed('v2');
	expect(flow.state).toBe('ready');
	expect(post).not.toHaveBeenCalled();
});

test('pristine ends between install and the decision: banner, no reload', () => {
	flow.installed('v2');
	pristine = false;
	flow.controllerChanged();
	expect(reload).not.toHaveBeenCalled();
	expect(flow.state).toBe('ready');
	// the new worker already runs, so Reload just reloads
	flow.press();
	expect(post).toHaveBeenCalledTimes(1);
	expect(reload).toHaveBeenCalledTimes(1);
});

test('automatic activation that never happens falls back to the banner, not a reload', () => {
	flow.installed('v2');
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS);
	expect(reload).not.toHaveBeenCalled();
	expect(flow.state).toBe('ready');
	flow.controllerChanged();
	expect(reload).not.toHaveBeenCalled();
});

test('press is ignored while a modal is locked', () => {
	midSession();
	flow.installed('v2');
	locked = true;
	flow.press();
	expect(post).not.toHaveBeenCalled();
	expect(flow.state).toBe('ready');
	locked = false;
	flow.press();
	expect(post).toHaveBeenCalledTimes(1);
});

test('foreign controllerchange in a pristine tab reloads once', () => {
	flow.controllerChanged();
	expect(reload).toHaveBeenCalledTimes(1);
	flow.controllerChanged();
	expect(reload).toHaveBeenCalledTimes(1);
});

test('foreign controllerchange in a busy tab shows the banner and keeps running', () => {
	midSession();
	flow.controllerChanged();
	expect(reload).not.toHaveBeenCalled();
	expect(flow.state).toBe('ready');
	flow.press();
	expect(post).not.toHaveBeenCalled();
	expect(reload).toHaveBeenCalledTimes(1);
});

test('no path reloads twice: automatic reload, then press and foreign change', () => {
	flow.installed('v2');
	flow.controllerChanged();
	flow.press();
	flow.controllerChanged();
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 3);
	expect(reload).toHaveBeenCalledTimes(1);
});

test('Reload pressed, then a send starts: controllerchange does not reload, banner returns', () => {
	midSession();
	flow.installed('v2');
	flow.press();
	locked = true;
	flow.controllerChanged();
	expect(reload).not.toHaveBeenCalled();
	expect(flow.state).toBe('ready');
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 2);
	expect(reload).not.toHaveBeenCalled();
	locked = false;
	flow.press();
	expect(reload).toHaveBeenCalledTimes(1);
	flow.press();
	expect(reload).toHaveBeenCalledTimes(1);
});

test('Reload pressed, then a send starts: the 3 s timer does not reload; later press reloads once', () => {
	midSession();
	flow.installed('v2');
	flow.press();
	locked = true;
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS);
	expect(reload).not.toHaveBeenCalled();
	expect(flow.state).toBe('ready');
	locked = false;
	flow.press();
	flow.controllerChanged();
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 2);
	expect(reload).toHaveBeenCalledTimes(1);
});
