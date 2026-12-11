import type { Component } from 'svelte';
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
	resolve(value: unknown): void;
}

/** A bottom sheet dragged down further than this many pixels closes. */
export const DRAG_CLOSE_PX = 80;

/** Whether releasing a sheet dragged down by `dy` pixels should dismiss it. */
export function shouldCloseSheet(dy: number, options: ModalOptions): boolean {
	return dy > DRAG_CLOSE_PX && !options.preventCloseOnClickBackdrop;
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
			const resolve = (value: unknown) => {
				const i = this.stack.findIndex((m) => m.id === id);
				if (i < 0) return;
				this.stack.splice(i, 1);
				done(value as T | undefined);
			};
			this.stack.push({ id, component, props, options, resolve });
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
	}): Promise<boolean> {
		return (await this.show(ModalConfirm, options)) === true;
	}

	async password(options: { title?: string; message?: string } = {}): Promise<string | null> {
		const v = await this.show(ModalPassword, options, { preventCloseOnClickBackdrop: true });
		return typeof v === 'string' ? v : null;
	}

	close(id: string): void {
		this.stack.find((m) => m.id === id)?.resolve(undefined);
	}
}

export const modal = new Modals();
