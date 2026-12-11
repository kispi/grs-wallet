<script lang="ts">
	import { qrSvg } from './qrSvg.js';

	interface Props {
		text: string;
		label: string;
		/** Puts the Groestlcoin mark in the middle (and raises error correction to match). */
		mark?: boolean;
	}

	let { text, label, mark = false }: Props = $props();

	// The markup comes from our own encoder and holds only numbers, so rendering it as HTML is safe.
	const svg = $derived(qrSvg(text, { mark }));
</script>

<div role="img" aria-label={label} class="aspect-square w-full overflow-hidden rounded-sm bg-white ring-1 ring-line-strong/50 [&>svg]:size-full">
	{@html svg}
</div>
