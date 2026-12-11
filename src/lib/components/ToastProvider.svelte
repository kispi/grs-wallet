<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import { toast, type ToastType } from '#lib/toast.svelte.js';

	const COLORS: Record<ToastType, string> = {
		success: 'text-success',
		info: 'text-accent',
		error: 'text-danger',
		warning: 'text-warning'
	};
</script>

<div
	role="status"
	aria-live="polite"
	class="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))]"
>
	{#each toast.items as item (item.id)}
		<div
			role={item.type === 'error' ? 'alert' : undefined}
			class="pointer-events-auto flex w-full max-w-md animate-toast-in items-center gap-3 rounded-2xl border border-line bg-surface p-4 text-base font-medium shadow-lg"
		>
			<span class="size-2.5 shrink-0 rounded-full bg-current {COLORS[item.type]}" aria-hidden="true"
			></span>
			<span class="min-w-0 flex-1 break-words">{item.text}</span>
			<button
				type="button"
				class="-m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-muted"
				aria-label={i18n.t('common.close')}
				onclick={() => toast.dismiss(item.id)}
			>
				<svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
					<path d="M6 6l12 12M18 6L6 18" />
				</svg>
			</button>
		</div>
	{/each}
</div>
