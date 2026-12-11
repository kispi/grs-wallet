import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RELOAD_FALLBACK_MS, UpdateFlow } from '#lib/updateFlow.js';

let post: ReturnType<typeof vi.fn<() => void>>;
let reload: ReturnType<typeof vi.fn<() => void>>;
let flow: UpdateFlow;

beforeEach(() => {
	vi.useFakeTimers();
	post = vi.fn<() => void>();
	reload = vi.fn<() => void>();
	flow = new UpdateFlow({ post, reload });
});
afterEach(() => vi.useRealTimers());

test('normal path: Reload posts once, reloads on controllerchange, timer cleared', () => {
	flow.installed();
	flow.press();
	expect(flow.state).toBe('reloading');
	expect(post).toHaveBeenCalledTimes(1);
	flow.controllerChanged();
	expect(reload).toHaveBeenCalledTimes(1);
	vi.advanceTimersByTime(RELOAD_FALLBACK_MS * 2);
	expect(reload).toHaveBeenCalledTimes(1);
});

test('foreign controllerchange then Reload reloads immediately without posting', () => {
	flow.installed();
	flow.controllerChanged();
	expect(flow.state).toBe('ready');
	expect(reload).not.toHaveBeenCalled();
	flow.press();
	expect(post).not.toHaveBeenCalled();
	expect(reload).toHaveBeenCalledTimes(1);
});

test('no controllerchange within 3 s reloads once and does not loop', () => {
	flow.installed();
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
	flow.installed();
	flow.press();
	flow.press();
	expect(post).toHaveBeenCalledTimes(1);
});
