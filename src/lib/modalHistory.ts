/**
 * One history entry for the whole modal layer, so the browser's Back button closes the top modal
 * instead of leaving the page. The layer pushes an entry when the first modal opens and goes back
 * once after the last one closes. Effects are injected so the logic runs without a browser.
 */
export interface ModalHistoryEffects {
	/** Adds the layer's history entry. */
	push(): void;
	/** Removes it again (`history.back()`). */
	back(): void;
	/** Runs `fn` later, returning a cancel function. */
	schedule(fn: () => void): () => void;
}

export interface ModalHistory {
	/** Call whenever the number of open modals changes. */
	onStackChange(size: number): void;
	/** Call on `popstate`. `close-top` means the user pressed Back: close the top modal. */
	onPop(): 'close-top' | 'ignore';
	/**
	 * Call when a real navigation is about to start (`beforeNavigate`): drops the layer and cancels a
	 * pending back before Kit pushes its entry, and holds off pushing a new layer until `onNavigated`.
	 */
	onNavigating(): void;
	/**
	 * Call after a real SvelteKit navigation. The layer entry now sits behind the new page, so it is
	 * dropped without a back(); if modals are still open, call `onStackChange` again to push a fresh entry.
	 */
	onNavigated(): void;
}

export function createModalHistory(effects: ModalHistoryEffects): ModalHistory {
	let size = 0;
	let layer = false; // we own one pushed entry
	let expectPop = 0; // pops caused by our own back()
	let pendingBack: (() => void) | null = null;
	let navigating = false; // a Kit navigation is in flight; a new layer entry would land under its page

	function cancelPendingBack() {
		pendingBack?.();
		pendingBack = null;
	}

	return {
		onStackChange(next) {
			size = next;
			if (size > 0) {
				if (navigating) return; // onNavigated re-syncs
				// A modal opened right after another closed reuses the entry instead of racing the async back.
				cancelPendingBack();
				if (!layer) {
					layer = true;
					effects.push();
				}
				return;
			}
			if (layer && !pendingBack) {
				pendingBack = effects.schedule(() => {
					pendingBack = null;
					if (size > 0 || !layer) return;
					layer = false;
					expectPop += 1;
					effects.back();
				});
			}
		},

		onNavigating() {
			navigating = true;
			cancelPendingBack();
			layer = false;
		},

		onNavigated() {
			navigating = false;
			cancelPendingBack();
			layer = false;
		},

		onPop() {
			if (expectPop > 0) {
				expectPop -= 1;
				return 'ignore';
			}
			if (!layer) return 'ignore';
			layer = false;
			cancelPendingBack();
			return 'close-top';
		}
	};
}
