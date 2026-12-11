import type { Component } from 'svelte';
import { backStack } from '#lib/backStack.js';
import ModalAlert from '#lib/components/modals/ModalAlert.svelte';
import ModalConfirm from '#lib/components/modals/ModalConfirm.svelte';
import ModalPassword from '#lib/components/modals/ModalPassword.svelte';

export interface ModalOptions {
	preventCloseOnClickBackdrop?: boolean;
	preventCloseOnEscape?: boolean;
}

export interface ModalEntry {
	id: string;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	component: Component<any>;
	props: Record<string, unknown>;
	options: ModalOptions;
	/** While true nothing but the component itself may close it (e.g. a payment is being sent). */
	locked: boolean;
	resolve(value: unknown): void;
}

/** A bottom sheet dragged down further than this many pixels closes. */
export const DRAG_CLOSE_PX = 80;

export type DismissVia = 'backdrop' | 'escape' | 'drag' | 'back';

/** Whether a user dismissal may close a modal. A locked modal ignores all of them, Back included. */
export function mayDismiss(via: DismissVia, modal: { locked: boolean; options: ModalOptions }): boolean {
	if (modal.locked) return false;
	if (via === 'escape') return !modal.options.preventCloseOnEscape;
	// A sheet that is only meant to close through its own button (preventCloseOnEscape) is not closed by Back either.
	if (via === 'back') return !modal.options.preventCloseOnEscape;
	return !modal.options.preventCloseOnClickBackdrop;
}

/** Whether releasing a sheet dragged down by `dy` pixels should dismiss it. */
export function shouldCloseSheet(dy: number, modal: { locked?: boolean; options: ModalOptions } | ModalOptions): boolean {
	const m = 'options' in modal ? modal : { options: modal };
	return dy > DRAG_CLOSE_PX && mayDismiss('drag', { locked: m.locked ?? false, options: m.options });
}

let counter = 0;

class Modals {
	stack = $state<ModalEntry[]>([]);

	/** Resolves with the value the modal passes to its `close` prop; `undefined` when it is just dismissed. */
	show<T = unknown>(
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		component: Component<any>,
		props: Record<string, unknown> = {},
		options: ModalOptions = {}
	): Promise<T | undefined> {
		return new Promise<T | undefined>((done) => {
			const id = `modal-${++counter}`;
			let release = () => {};
			const resolve = (value: unknown) => {
				const i = this.stack.findIndex((m) => m.id === id);
				if (i < 0) return;
				this.stack.splice(i, 1);
				release();
				done(value as T | undefined);
			};
			this.stack.push({ id, component, props, options, locked: false, resolve });
			// Browser Back closes the top sheet unless it is locked or only closes through its own button.
			release = backStack.push({
				onBack: () => {
					const entry = this.stack.find((m) => m.id === id);
					if (!entry) return;
					if (!mayDismiss('back', entry)) return false;
					resolve(undefined);
				}
			});
		});
	}

	async alert(message: string | { title?: string; message: string }): Promise<void> {
		const props = typeof message === 'string' ? { message } : message;
		await this.show(ModalAlert, props);
	}

	async confirm(options: {
		title?: string;
		message?: string;
		confirmText?: string;
		cancelText?: string;
		danger?: boolean;
		phrase?: string;
		phrasePrompt?: string;
	}): Promise<boolean> {
		return (await this.show(ModalConfirm, options)) === true;
	}

	async password(options: { title?: string; message?: string } = {}): Promise<string | null> {
		const v = await this.show(ModalPassword, options, { preventCloseOnClickBackdrop: true });
		return typeof v === 'string' ? v : null;
	}

	setLocked(id: string, locked: boolean): void {
		const entry = this.stack.find((m) => m.id === id);
		if (entry) entry.locked = locked;
	}

	/** Closes every modal, locked or not. For leaving the whole sheet layer, e.g. to start the restore flow. */
	closeAll(): void {
		for (const m of [...this.stack]) m.resolve(undefined);
	}

	close(id: string): void {
		this.stack.find((m) => m.id === id)?.resolve(undefined);
	}
}

export const modal = new Modals();
