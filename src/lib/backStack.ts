import { touch } from '#lib/pristine.js';

/**
 * What the browser's Back button does inside the app. Screens, steps and sheets are not routes, so each one
 * that has something to undo registers a consumer; the layer owns ONE history entry while at least one
 * consumer exists. Back (a popstate on that entry) runs the top consumer, then the entry is pushed again if
 * anyone is left. When the last consumer goes away through the UI the entry is removed with one deferred
 * `history.back()`. The on-screen back buttons call the same `onBack` the system Back runs. Effects are
 * injected so the logic runs without a browser. Nothing is ever written into history.state or the URL.
 */
export interface BackConsumer {
	/** Undo one step. Return `false` to refuse (locked, busy): nothing changed and Back is swallowed. */
	onBack(): boolean | void;
}

export interface BackStackEffects {
	/** Adds the layer's history entry. */
	push(): void;
	/** Removes it again (`history.back()`). */
	back(): void;
	/** Runs `fn` later (after pending UI updates), returning a cancel function. */
	schedule(fn: () => void): () => void;
}

export interface BackStack {
	/** Registers a consumer above all current ones. The disposer is idempotent. */
	push(consumer: BackConsumer): () => void;
	/** Call on `popstate`. */
	pop(): void;
	/**
	 * Call when a real navigation is about to start (`beforeNavigate`): drops the layer and cancels a pending
	 * back before Kit pushes its entry, and holds off pushing a new layer until `navigated`.
	 */
	navigating(): void;
	/**
	 * Call once a real SvelteKit navigation has settled (repeat calls for the same navigation are ignored). The layer entry now sits behind the new page, so it is
	 * dropped without a back(); if consumers remain a fresh entry is pushed.
	 */
	navigated(): void;
	readonly size: number;
}

export function createBackStack(effects: BackStackEffects): BackStack {
	const consumers: BackConsumer[] = [];
	let layer = false; // we own one pushed entry
	let expectPop = 0; // pops caused by our own back()
	let pendingBack: (() => void) | null = null;
	let recheck: (() => void) | null = null;
	let navigating = false; // a Kit navigation is in flight; a new layer entry would land under its page

	function cancelPending() {
		pendingBack?.();
		pendingBack = null;
		recheck?.();
		recheck = null;
	}

	function sync() {
		if (consumers.length > 0) {
			// navigated() and the expected pop of our own back() re-sync. Pushing while a traversal is still in
			// flight would land the new entry on the wrong side of it.
			if (navigating || expectPop > 0) return;
			// A consumer registered right after another left reuses the entry instead of racing the async back.
			pendingBack?.();
			pendingBack = null;
			if (!layer) {
				layer = true;
				effects.push();
			}
			return;
		}
		// A Back pressed while this deferred back() is still in flight is a Back from the page below (the sheet was
		// already closed by its own button), so leaving the site is the intended result.
		if (layer && !pendingBack) {
			pendingBack = effects.schedule(() => {
				pendingBack = null;
				if (consumers.length > 0 || !layer) return;
				layer = false;
				expectPop += 1;
				effects.back();
			});
		}
	}

	return {
		get size() {
			return consumers.length;
		},

		push(consumer) {
			touch(); // a sheet, an onboarding step or a send step: the session is no longer untouched
			consumers.push(consumer);
			sync();
			return () => {
				const i = consumers.indexOf(consumer);
				if (i < 0) return;
				consumers.splice(i, 1);
				sync();
			};
		},

		pop() {
			if (expectPop > 0) {
				expectPop -= 1;
				if (expectPop === 0) sync(); // consumers that registered while the back was in flight get their entry now
				return;
			}
			if (!layer) return; // Forward onto a leftover entry, or a pop that is not ours: harmless
			layer = false;
			cancelPending();
			const top = consumers.at(-1);
			if (!top) return;
			if (top.onBack() === false) {
				sync(); // refused: put the entry back so the next Back is again ours
				return;
			}
			// The consumer may leave (or others join) only after the UI has updated; look again then.
			recheck = effects.schedule(() => {
				recheck = null;
				sync();
			});
		},

		navigating() {
			navigating = true;
			cancelPending();
			layer = false;
		},

		navigated() {
			// afterNavigate and `complete` both report the same navigation: only the first one counts.
			if (!navigating) return;
			navigating = false;
			cancelPending();
			layer = false;
			sync();
		}
	};
}

/** The app's single back stack. Without a browser (unit tests) it has no history to touch. */
export const backStack = createBackStack({
	push: () => {
		if (typeof history !== 'undefined') history.pushState(history.state, '');
	},
	back: () => {
		if (typeof history !== 'undefined') history.back();
	},
	schedule: (fn) => {
		const t = setTimeout(fn, 0);
		return () => clearTimeout(t);
	}
});
