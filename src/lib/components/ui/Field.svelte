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
		/** Monospaced text, for addresses and URLs. */
		mono?: boolean;
	}

	let { label, value = $bindable(''), error = '', hint = '', trailing, mono = false, class: extra = '', ...rest }: Props = $props();

	const uid = $props.id();
	const inputId = $derived(rest.id ?? `field-${uid}`);
	const errorId = $derived(`${inputId}-error`);
	const hintId = $derived(`${inputId}-hint`);
	const describedBy = $derived([hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined);
</script>

<div class="flex w-full flex-col gap-2 {extra}">
	<label for={inputId} class="tx-label px-1">{label}</label>
	<div
		class="flex min-h-14 items-center rounded-2xl border-2 bg-card px-4 shadow-card transition-colors focus-within:border-accent {error
			? 'border-danger'
			: 'border-transparent'}"
	>
		<input
			{...rest}
			id={inputId}
			bind:value
			aria-invalid={error ? true : undefined}
			aria-describedby={describedBy}
			class="min-w-0 flex-1 bg-transparent py-3 text-lg text-fg outline-none placeholder:text-muted {mono ? 'font-mono text-base' : ''}"
		/>
		{@render trailing?.()}
	</div>
	{#if hint}<p id={hintId} class="px-1 text-base whitespace-pre-line text-muted">{hint}</p>{/if}
	<!-- Always rendered so a new error does not shift the layout under the user's thumb. -->
	<p id={errorId} role="alert" class="min-h-6 px-1 text-base text-danger">{error}</p>
</div>
