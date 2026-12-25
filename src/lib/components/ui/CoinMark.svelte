<script lang="ts">
	import type { ChainId } from '#lib/chains.js';
	import { coinMarkShapes, COIN_MARK_SIZE } from './coinMark.js';
	import GrsMark from './GrsMark.svelte';

	/** The mark of a coin. Decorative (the ticker next to it carries the meaning); callers size it with a class. */
	let { coin, class: cls = '' }: { coin: ChainId; class?: string } = $props();
</script>

{#if coin === 'grs'}
	<GrsMark class={cls} />
{:else}
	<svg class={cls} viewBox="0 0 {COIN_MARK_SIZE} {COIN_MARK_SIZE}" aria-hidden="true" focusable="false">
		<!-- eslint-disable-next-line svelte/no-at-html-tags -- constant shapes from coinMark.ts -->
		{@html coinMarkShapes(coin)}
	</svg>
{/if}
