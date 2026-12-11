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
		primary: 'bg-accent text-accent-fg active:brightness-90',
		secondary: 'bg-accent-soft text-accent active:brightness-95',
		danger: 'bg-danger text-danger-fg active:brightness-90',
		ghost: 'bg-transparent text-muted active:bg-line/60'
	};
</script>

<button
	{type}
	disabled={disabled || loading}
	aria-busy={loading}
	class="relative inline-flex min-h-14 w-full items-center justify-center rounded-2xl px-6 text-lg font-semibold transition disabled:opacity-50 {VARIANTS[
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
