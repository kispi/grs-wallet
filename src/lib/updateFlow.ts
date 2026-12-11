import { nextUpdateState, shouldReloadNow, type UpdateEvent, type UpdateState } from '#lib/pwa.js';

/** How long to wait for the new worker to take over before reloading anyway. */
export const RELOAD_FALLBACK_MS = 3000;

export interface UpdateFlowDeps {
	/** Tells the waiting worker to activate. */
	post(): void;
	reload(): void;
	onChange?(state: UpdateState): void;
}

/** The page side of a service worker update; DOM access is injected so it can be tested. */
export class UpdateFlow {
	state: UpdateState = 'idle';
	private waiting = false;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private reloaded = false;

	constructor(private deps: UpdateFlowDeps) {}

	private move(event: UpdateEvent): boolean {
		const reload = shouldReloadNow(this.state, event);
		this.state = nextUpdateState(this.state, event);
		this.deps.onChange?.(this.state);
		return reload;
	}

	private reloadOnce(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (this.reloaded) return;
		this.reloaded = true;
		this.deps.reload();
	}

	/** A newer worker is installed and waiting. */
	installed(): void {
		this.waiting = true;
		this.move('installed');
	}

	/** The controller changed. Only a change we asked for reloads; a foreign one just shows the notice. */
	controllerChanged(): void {
		if (this.move('controllerchange')) this.reloadOnce();
		else this.waiting = false;
	}

	/** The explicit Reload press. */
	press(): void {
		if (this.state === 'idle' || this.state === 'reloading') return;
		if (!this.waiting) return this.reloadOnce();
		this.move('reload');
		this.deps.post();
		// A waiting worker that went redundant never answers; do not leave the button disabled.
		this.timer = setTimeout(() => this.reloadOnce(), RELOAD_FALLBACK_MS);
	}
}
