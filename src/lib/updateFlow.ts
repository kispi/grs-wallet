import { nextUpdateState, shouldReloadNow, type UpdateEvent, type UpdateState } from '#lib/pwa.js';

/** How long to wait for the new worker to take over before reloading anyway. */
export const RELOAD_FALLBACK_MS = 3000;

/** After the app starts, a new version that is ready within this long may still be applied without a banner. */
export const AUTO_WINDOW_MS = 5000;

export interface UpdateFlowDeps {
	/** Tells the waiting worker to activate. */
	post(): void;
	reload(): void;
	onChange?(state: UpdateState): void;
	/** True until the person did anything since this page load (opened a sheet, left Welcome, typed). */
	pristine(): boolean;
	/** True while a modal is locked (a send is in progress). */
	locked(): boolean;
	/** Remembers, across reloads of this tab, which version we already activated automatically. */
	marker: { has(key: string): boolean; set(key: string): void };
}

/** The page side of a service worker update; DOM access is injected so it can be tested. */
export class UpdateFlow {
	state: UpdateState = 'idle';
	private waiting = false;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private reloaded = false;
	private windowOpen = false;
	/** We activated the waiting worker ourselves and reload when it takes over, if still pristine. */
	private auto = false;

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
		if (this.deps.locked()) {
			// A send started after Reload was pressed: never reload under it. Back to the banner, so Reload can be pressed again.
			this.state = 'ready';
			this.deps.onChange?.(this.state);
			return;
		}
		this.reloaded = true;
		this.deps.reload();
	}

	/** The page just started: the window for applying an update without a banner opens. */
	start(): void {
		this.windowOpen = true;
		setTimeout(() => (this.windowOpen = false), AUTO_WINDOW_MS);
	}

	/** A newer worker is installed and waiting; `key` names that version. */
	installed(key: string): void {
		this.waiting = true;
		const early = this.windowOpen && this.deps.pristine() && !this.reloaded && !this.deps.marker.has(key);
		if (!early) {
			this.move('installed');
			return;
		}
		// Set before activating: if the activation fails, the next load shows the banner instead of trying again.
		this.deps.marker.set(key);
		this.auto = true;
		this.deps.post();
		this.timer = setTimeout(() => this.autoFailed(), RELOAD_FALLBACK_MS);
	}

	/** The automatic activation did not go through (or the person got busy): fall back to the banner. */
	private autoFailed(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		this.auto = false;
		this.move('installed');
	}

	/**
	 * The controller changed. After our own press it reloads. After our automatic activation it reloads only
	 * while the person has still done nothing. A foreign change reloads a pristine tab and only shows the notice
	 * in a busy one.
	 */
	controllerChanged(): void {
		if (this.auto) {
			if (this.deps.pristine()) {
				this.auto = false;
				return this.reloadOnce();
			}
			this.waiting = false;
			return this.autoFailed();
		}
		if (this.state === 'idle' && this.deps.pristine()) return this.reloadOnce();
		this.waiting = false;
		if (this.move('controllerchange')) this.reloadOnce();
	}

	/** The explicit Reload press. */
	press(): void {
		if (this.state === 'idle' || this.state === 'reloading' || this.deps.locked()) return;
		if (!this.waiting) return this.reloadOnce();
		this.move('reload');
		this.deps.post();
		// A waiting worker that went redundant never answers; do not leave the button disabled.
		this.timer = setTimeout(() => this.reloadOnce(), RELOAD_FALLBACK_MS);
	}
}
