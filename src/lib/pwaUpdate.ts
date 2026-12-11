import { isUpdateReady } from '#lib/pwa.js';

export const SKIP_WAITING = 'SKIP_WAITING';

/**
 * Calls `onUpdate` once when a newer service worker is installed and waiting.
 * The new version never takes over by itself (a reload could interrupt a payment):
 * it waits until the person reloads or leaves, and only then is told to activate.
 */
export async function watchForUpdate(onUpdate: () => void): Promise<void> {
	if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
	const container = navigator.serviceWorker;
	let notified = false;

	const notify = (worker: ServiceWorker) => {
		if (notified) return;
		notified = true;
		onUpdate();
		// Activating while the page is going away cannot disturb anything on screen.
		addEventListener('pagehide', () => worker.postMessage({ type: SKIP_WAITING }), { once: true });
	};

	const registration = await container.ready;
	if (registration.waiting && container.controller) notify(registration.waiting);

	registration.addEventListener('updatefound', () => {
		const worker = registration.installing;
		worker?.addEventListener('statechange', () => {
			if (isUpdateReady(worker.state, container.controller !== null)) notify(worker);
		});
	});
}
