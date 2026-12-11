<script lang="ts">
	import { MARK_DISC, MARK_RIM, MARK_VIEWBOX } from './grsMark.js';

	/**
	 * The Groestlcoin mark (the project's own vector, MIT-licensed repository). Decorative: it never carries meaning on
	 * its own, so it is hidden from assistive tech. The disc and glyph are drawn undistorted; callers size it with a class.
	 */
	let { class: cls = '' }: { class?: string } = $props();
</script>

<svg class={cls} viewBox={MARK_VIEWBOX} aria-hidden="true" focusable="false">
	<defs>
		<linearGradient id="grs-mark" gradientUnits="userSpaceOnUse" x1="177" y1="177" x2="778" y2="778">
			<stop offset="0" stop-color="#00a2d4" />
			<stop offset="1" stop-color="#00669a" />
		</linearGradient>
		<linearGradient id="grs-markr" gradientUnits="userSpaceOnUse" x1="800" y1="800" x2="158" y2="158">
			<stop offset="0" stop-color="#2fb4e6" />
			<stop offset="1" stop-color="#6fd8fb" />
		</linearGradient>
	</defs>
	<circle cx="478" cy="478" r="452" fill="#fff" />
	<path fill="url(#grs-mark)" d={MARK_DISC} />
	<path fill="url(#grs-markr)" d={MARK_RIM} />
</svg>
