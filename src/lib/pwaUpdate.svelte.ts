import { isUpdateReady, shortCommit, type UpdateState } from '#lib/pwa.js';
import { isPristine, touch } from '#lib/pristine.js';
import { modal } from '#lib/modal.svelte.js';
import { UpdateFlow } from '#lib/updateFlow.js';

export const SKIP_WAITING = 'SKIP_WAITING';
export const GET_VERSION = 'GET_VERSION';
const MARKER_KEY = 'grs-auto-update';
/** How long to wait for the waiting worker to name its version before using its script URL as the key. */
const VERSION_WAIT_MS = 1000;

// sessionStorage survives the reload we cause. If it is unavailable, never reload on our own.
const marker = {
	has(key: string): boolean {
		try {
			return sessionStorage.getItem(MARKER_KEY) === key;
		} catch {
			return true;
		}
	},
	set(key: string): void {
		try {
			sessionStorage.setItem(MARKER_KEY, key);
		} catch {
			// has() already answers true
		}
	}
};

class PwaUpdate {
	state = $state<UpdateState>('idle');
	/** First 7 characters of the commit the waiting version was built from; empty until known. */
	commit = $state('');
	private waiting: ServiceWorker | null = null;
	private flow = new UpdateFlow({
		post: () => this.waiting?.postMessage({ type: SKIP_WAITING }),
		reload: () => location.reload(),
		pristine: isPristine,
		locked: () => modal.stack.some((m) => m.locked),
		marker,
		onChange: (s) => (this.state = s)
	});

	/**
	 * Starts watching. A newer worker found in the first seconds of an untouched session is applied at once;
	 * otherwise it waits until `reload()` is pressed.
	 */
	async watch(): Promise<void> {
		if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
		const container = navigator.serviceWorker;

		this.flow.start();
		// Typing is not a back-stack event, so it is caught here.
		addEventListener('input', touch, { capture: true, once: true });

		const found = async (worker: ServiceWorker) => {
			this.waiting = worker;
			const version = await this.askVersion(worker);
			this.flow.installed(version || worker.scriptURL);
		};

		const registration = await container.ready;
		if (registration.waiting && container.controller) void found(registration.waiting);
		registration.addEventListener('updatefound', () => {
			const worker = registration.installing;
			worker?.addEventListener('statechange', () => {
				if (isUpdateReady(worker.state, container.controller !== null)) void found(worker);
			});
		});
		container.addEventListener('controllerchange', () => this.flow.controllerChanged());
	}

	/** Asks the waiting worker for its build version; resolves with '' if it does not answer in time. */
	private askVersion(worker: ServiceWorker): Promise<string> {
		return new Promise((resolve) => {
			const channel = new MessageChannel();
			const timer = setTimeout(() => {
				channel.port1.close();
				resolve('');
			}, VERSION_WAIT_MS);
			channel.port1.onmessage = (event) => {
				clearTimeout(timer);
				this.commit = shortCommit(event.data);
				channel.port1.close();
				resolve(typeof event.data === 'string' ? event.data : '');
			};
			worker.postMessage({ type: GET_VERSION }, [channel.port2]);
		});
	}

	/** The explicit Reload press. */
	reload(): void {
		this.flow.press();
	}
}

export const pwaUpdate = new PwaUpdate();
