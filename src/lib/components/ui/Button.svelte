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

	// Press ripples come from the root layout (lib/ui/ripple.ts); here only the resting look and the press scale.
	const VARIANTS: Record<Variant, string> = {
		primary: 'bg-accent text-accent-fg shadow-glow disabled:shadow-none hover:brightness-110 disabled:hover:brightness-100',
		secondary: 'bg-accent-soft text-accent hover:brightness-95 disabled:hover:brightness-100',
		danger: 'bg-danger/12 text-danger hover:bg-danger/18',
		ghost: 'bg-transparent text-accent hover:bg-accent-soft/60'
	};
</script>

<button
	{type}
	disabled={disabled || loading}
	aria-busy={loading}
	data-haptic
	class="relative inline-flex min-h-14 w-full items-center justify-center rounded-2xl px-5 text-base font-semibold tx-btn transition duration-150 ease-out active:scale-[0.97] disabled:opacity-45 {VARIANTS[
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
