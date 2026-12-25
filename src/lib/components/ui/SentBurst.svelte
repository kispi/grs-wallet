<script lang="ts">
	import type { ChainId } from '#lib/chains.js';
	import CoinMark from './CoinMark.svelte';

	let { coin }: { coin: ChainId } = $props();

	/**
	 * A payment went out: the mark settles, a ring draws itself closed around it, a soft pulse and three thin arcs
	 * sweep outward and a check stroke is drawn on a badge. About 1.3 seconds, SVG and CSS only. Under reduced
	 * motion the global rule collapses every animation to its final frame.
	 */
	const ARCS = [
		{ r0: '-20deg', r1: '40deg', delay: '0.55s' },
		{ r0: '100deg', r1: '160deg', delay: '0.68s' },
		{ r0: '220deg', r1: '280deg', delay: '0.81s' }
	];
</script>

<span class="relative inline-block size-40 text-accent" aria-hidden="true">
	<svg viewBox="0 0 160 160" class="absolute inset-0 size-full overflow-visible" fill="none" stroke="currentColor">
		<circle cx="80" cy="80" r="58" fill="currentColor" stroke="none" class="animate-pulse-out" style="transform-origin: 80px 80px; animation-delay: 0.5s" />
		<circle
			cx="80"
			cy="80"
			r="62"
			stroke-width="2.5"
			stroke-linecap="round"
			pathLength="1"
			stroke-dasharray="1"
			transform="rotate(-90 80 80)"
			class="animate-ring-draw"
			style="animation-delay: 0.1s"
		/>
		{#each ARCS as arc (arc.r0)}
			<path
				d="M80 4A76 76 0 0 1 128 18"
				stroke-width="1.5"
				stroke-linecap="round"
				class="animate-arc-out"
				style="transform-origin: 80px 80px; --r0: {arc.r0}; --r1: {arc.r1}; animation-delay: {arc.delay}"
			/>
		{/each}
	</svg>
	<CoinMark {coin} class="mark-glow animate-mark-in absolute inset-[24%] size-[52%]" />
	<svg viewBox="0 0 160 160" class="absolute inset-0 size-full overflow-visible" fill="none">
		<g class="animate-badge-pop" style="transform-origin: 118px 118px; animation-delay: 0.75s">
			<circle cx="118" cy="118" r="17" fill="var(--accent)" stroke="var(--bg)" stroke-width="3" />
			<path
				d="M110 118.5l5.5 5.5L127 112"
				stroke="var(--accent-fg)"
				stroke-width="3.4"
				stroke-linecap="round"
				stroke-linejoin="round"
				pathLength="1"
				stroke-dasharray="1"
				class="animate-ring-draw"
				style="animation-delay: 0.95s; animation-duration: 0.35s"
			/>
		</g>
	</svg>
</span>
