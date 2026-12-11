<script lang="ts" generics="T extends string">
	/** A pill switch with 2 to 4 options, like the segmented control of a settings screen. */
	interface Props {
		/** Names the group for screen readers. */
		label: string;
		options: { value: T; label: string }[];
		value: T;
		onselect: (value: T) => void;
		class?: string;
	}

	let { label, options, value, onselect, class: extra = '' }: Props = $props();
</script>

<div role="group" aria-label={label} class="flex gap-1 rounded-full bg-surface-2 p-1 ring-1 ring-line/80 ring-inset {extra}">
	{#each options as option (option.value)}
		<button
			type="button"
			data-haptic
			aria-pressed={value === option.value}
			class="min-h-11 flex-1 rounded-full px-4 text-sm font-semibold transition-colors duration-200 {value === option.value
				? 'bg-card text-accent shadow-card'
				: 'text-muted'}"
			onclick={() => onselect(option.value)}
		>
			{option.label}
		</button>
	{/each}
</div>
