import { isUpdateReady, nextUpdateState, shouldReloadNow, type UpdateEvent, type UpdateState } from '#lib/pwa.js';

export const SKIP_WAITING = 'SKIP_WAITING';

class PwaUpdate {
	state = $state<UpdateState>('idle');
	private waiting: ServiceWorker | null = null;

	private dispatch(event: UpdateEvent): void {
		const reload = shouldReloadNow(this.state, event);
		this.state = nextUpdateState(this.state, event);
		if (reload) location.reload();
	}

	/** Starts watching; a newer worker only ever waits until `reload()` is pressed. */
	async watch(): Promise<void> {
		if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
		const container = navigator.serviceWorker;

		const found = (worker: ServiceWorker) => {
			this.waiting = worker;
			this.dispatch('installed');
		};

		const registration = await container.ready;
		if (registration.waiting && container.controller) found(registration.waiting);
		registration.addEventListener('updatefound', () => {
			const worker = registration.installing;
			worker?.addEventListener('statechange', () => {
				if (isUpdateReady(worker.state, container.controller !== null)) found(worker);
			});
		});
		// A controller that changes without our asking (another tab pressed Reload) only shows the notice.
		container.addEventListener('controllerchange', () => this.dispatch('controllerchange'));
	}

	/** The explicit Reload press: activate the waiting worker, then reload once it has taken over. */
	reload(): void {
		if (this.state === 'idle') return;
		if (this.waiting && this.state === 'ready') {
			this.dispatch('reload');
			this.waiting.postMessage({ type: SKIP_WAITING });
		} else {
			// Nothing waits here (another tab already activated the new version): just load it.
			location.reload();
		}
	}
}

export const pwaUpdate = new PwaUpdate();
