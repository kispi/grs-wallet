<script lang="ts">
	import { qrSvg } from './qrSvg.js';

	interface Props {
		text: string;
		label: string;
	}

	let { text, label }: Props = $props();

	// The markup comes from our own encoder and holds only numbers, so rendering it as HTML is safe.
	const svg = $derived(qrSvg(text));
</script>

<div role="img" aria-label={label} class="aspect-square w-full overflow-hidden rounded-2xl bg-white [&>svg]:size-full">
	{@html svg}
</div>
