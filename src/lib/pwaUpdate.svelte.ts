import { isUpdateReady, type UpdateState } from '#lib/pwa.js';
import { UpdateFlow } from '#lib/updateFlow.js';

export const SKIP_WAITING = 'SKIP_WAITING';

class PwaUpdate {
	state = $state<UpdateState>('idle');
	private waiting: ServiceWorker | null = null;
	private flow = new UpdateFlow({
		post: () => this.waiting?.postMessage({ type: SKIP_WAITING }),
		reload: () => location.reload(),
		onChange: (s) => (this.state = s)
	});

	/** Starts watching; a newer worker only ever waits until `reload()` is pressed. */
	async watch(): Promise<void> {
		if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
		const container = navigator.serviceWorker;

		const found = (worker: ServiceWorker) => {
			this.waiting = worker;
			this.flow.installed();
		};

		const registration = await container.ready;
		if (registration.waiting && container.controller) found(registration.waiting);
		registration.addEventListener('updatefound', () => {
			const worker = registration.installing;
			worker?.addEventListener('statechange', () => {
				if (isUpdateReady(worker.state, container.controller !== null)) found(worker);
			});
		});
		container.addEventListener('controllerchange', () => this.flow.controllerChanged());
	}

	/** The explicit Reload press. */
	reload(): void {
		this.flow.press();
	}
}

export const pwaUpdate = new PwaUpdate();
