<script lang="ts">
	import { qrSvg } from './qrSvg.js';
	import type { ChainId } from '#lib/chains.js';

	interface Props {
		text: string;
		label: string;
		/** Puts this coin's mark in the middle (and raises error correction to match). */
		mark?: ChainId;
	}

	let { text, label, mark }: Props = $props();

	// The markup comes from our own encoder and constant mark shapes, so rendering it as HTML is safe.
	const svg = $derived(qrSvg(text, { mark }));
</script>

<div role="img" aria-label={label} class="aspect-square w-full overflow-hidden rounded-3xl bg-white shadow-card [&>svg]:size-full">
	{@html svg}
</div>
