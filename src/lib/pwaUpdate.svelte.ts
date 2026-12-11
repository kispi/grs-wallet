import { isUpdateReady, shortCommit, type UpdateState } from '#lib/pwa.js';
import { UpdateFlow } from '#lib/updateFlow.js';

export const SKIP_WAITING = 'SKIP_WAITING';
export const GET_VERSION = 'GET_VERSION';

class PwaUpdate {
	state = $state<UpdateState>('idle');
	/** First 7 characters of the commit the waiting version was built from; empty until known. */
	commit = $state('');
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
			this.askVersion(worker);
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

	/** Asks the waiting worker for its build version; the banner works without the answer. */
	private askVersion(worker: ServiceWorker): void {
		const channel = new MessageChannel();
		channel.port1.onmessage = (event) => {
			this.commit = shortCommit(event.data);
			channel.port1.close();
		};
		worker.postMessage({ type: GET_VERSION }, [channel.port2]);
	}

	/** The explicit Reload press. */
	reload(): void {
		this.flow.press();
	}
}

export const pwaUpdate = new PwaUpdate();
