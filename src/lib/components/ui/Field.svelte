<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLInputAttributes, 'children'> {
		label: string;
		value?: string;
		error?: string;
		/** Help text under the input; linked to it for screen readers. */
		hint?: string;
		/** Rendered inside the input box on the right, e.g. a show/hide button. */
		trailing?: Snippet;
	}

	let { label, value = $bindable(''), error = '', hint = '', trailing, class: extra = '', ...rest }: Props = $props();

	const uid = $props.id();
	const inputId = $derived(rest.id ?? `field-${uid}`);
	const errorId = $derived(`${inputId}-error`);
	const hintId = $derived(`${inputId}-hint`);
	const describedBy = $derived([hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined);
</script>

<div class="flex w-full flex-col gap-2 {extra}">
	<label for={inputId} class="tx-label">{label}</label>
	<div
		class="flex min-h-14 items-center rounded-lg border bg-surface-2 px-4 transition-shadow focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_28%,transparent)] {error
			? 'border-danger'
			: 'border-line-strong/60'}"
	>
		<input
			{...rest}
			id={inputId}
			bind:value
			aria-invalid={error ? true : undefined}
			aria-describedby={describedBy}
			class="min-w-0 flex-1 bg-transparent py-3 font-mono text-lg text-fg outline-none placeholder:text-muted"
		/>
		{@render trailing?.()}
	</div>
	{#if hint}<p id={hintId} class="text-base whitespace-pre-line text-muted">{hint}</p>{/if}
	<!-- Always rendered so a new error does not shift the layout under the user's thumb. -->
	<p id={errorId} role="alert" class="min-h-6 text-base text-danger">{error}</p>
</div>
