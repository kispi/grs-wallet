export type ToastType = 'success' | 'info' | 'error' | 'warning';
export interface ToastItem {
	id: string;
	text: string;
	type: ToastType;
}

const LIFETIME_MS = 3000;

let counter = 0;

class Toasts {
	items = $state<ToastItem[]>([]);

	private add(type: ToastType, text: string): string {
		const id = `toast-${++counter}`;
		this.items.push({ id, text, type });
		setTimeout(() => this.dismiss(id), LIFETIME_MS);
		return id;
	}

	success(text: string): string {
		return this.add('success', text);
	}
	error(text: string): string {
		return this.add('error', text);
	}
	info(text: string): string {
		return this.add('info', text);
	}
	warning(text: string): string {
		return this.add('warning', text);
	}

	dismiss(id: string): void {
		const i = this.items.findIndex((t) => t.id === id);
		if (i >= 0) this.items.splice(i, 1);
	}
}

export const toast = new Toasts();
