<script lang="ts">
	import BrandMark from './BrandMark.svelte';

	/** The app mark with a slow instrument ring around it. The mark itself is never touched; the ring sits outside it. */
	let { class: cls = '', ticks = true }: { class?: string; ticks?: boolean } = $props();

	// Ruler ticks every 5 degrees, a longer one every 30, on a ring between the mark and the orbit.
	const TICKS = Array.from({ length: 72 }, (_, i) => {
		const a = (i * 5 * Math.PI) / 180;
		const r1 = i % 6 === 0 ? 62 : 65;
		const p = (r: number) => `${(80 + r * Math.sin(a)).toFixed(1)} ${(80 - r * Math.cos(a)).toFixed(1)}`;
		return `M${p(r1)}L${p(68)}`;
	}).join('');
</script>

<span class="relative inline-block shrink-0 text-accent {cls}" aria-hidden="true">
	<svg viewBox="0 0 160 160" class="absolute inset-0 size-full" fill="none">
		<g class="origin-center animate-orbit" stroke="currentColor" opacity="0.5">
			<circle cx="80" cy="80" r="77" stroke-width="0.8" stroke-dasharray="1.5 5" />
			<circle cx="80" cy="3" r="2.4" fill="currentColor" stroke="none" />
		</g>
		{#if ticks}<path d={TICKS} stroke="currentColor" stroke-width="0.9" opacity="0.5" />{/if}
		<circle cx="80" cy="80" r="56" stroke="currentColor" stroke-width="1.2" opacity="0.8" />
		<g class="origin-center animate-sweep">
			<path d="M80 6A74 74 0 0 1 144 43" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity="0.9" />
		</g>
	</svg>
	<BrandMark tile={false} class="absolute inset-[16%] size-[68%]" />
</span>
