<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

	interface Props extends Omit<HTMLButtonAttributes, 'children'> {
		variant?: Variant;
		loading?: boolean;
		children?: Snippet;
	}

	let {
		variant = 'primary',
		loading = false,
		disabled = false,
		type = 'button',
		class: extra = '',
		children,
		...rest
	}: Props = $props();

	const VARIANTS: Record<Variant, string> = {
		primary: 'bg-accent text-accent-fg shadow-glow hover:brightness-110 active:brightness-90 disabled:shadow-none disabled:hover:brightness-100',
		secondary: 'border border-line-strong bg-accent-soft text-accent hover:border-accent active:brightness-95 disabled:hover:border-line-strong',
		danger: 'border border-danger/70 bg-danger/10 text-danger hover:border-danger hover:bg-danger/18 active:bg-danger/25',
		ghost: 'bg-transparent text-muted hover:bg-line/40 hover:text-fg active:bg-line/60'
	};
</script>

<button
	{type}
	disabled={disabled || loading}
	aria-busy={loading}
	class="relative inline-flex min-h-14 w-full items-center justify-center rounded-lg px-4 text-base font-bold tx-btn transition duration-150 active:scale-[0.98] disabled:opacity-50 {VARIANTS[
		variant
	]} {extra}"
	{...rest}
>
	<span class="inline-flex items-center gap-2 {loading ? 'invisible' : ''}">
		{@render children?.()}
	</span>
	{#if loading}
		<span
			class="absolute size-6 animate-spin rounded-full border-[3px] border-current border-t-transparent"
			aria-hidden="true"
		></span>
	{/if}
</button>
