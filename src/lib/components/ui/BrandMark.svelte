<script lang="ts">
	import { BRAND_ARMS, BRAND_KEY, BRAND_STROKE, BRAND_TILE } from './brandMark.js';

	/** The app's mark. Decorative, so hidden from assistive tech; callers size it with a class. `tile` adds the dark square. */
	let { class: cls = '', tile = true }: { class?: string; tile?: boolean } = $props();
</script>

<svg class={cls} viewBox="0 0 100 100" fill="none" stroke-width={BRAND_STROKE} aria-hidden="true" focusable="false">
	{#if tile}<rect width="100" height="100" rx="20" fill={BRAND_TILE} />{/if}
	{#each BRAND_ARMS as arm (arm.color)}<path d={arm.d} stroke={arm.color} />{/each}
	<path d={BRAND_KEY} fill={tile ? '#fff' : 'currentColor'} />
</svg>
