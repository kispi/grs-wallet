<script lang="ts">
	import { onMount } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { cameraErrorCode } from './cameraError.js';

	interface Props {
		/** Called once with the first text read from a QR code; the camera is stopped right after. */
		onscan: (text: string) => void;
		/** Called with `camera.denied` or `camera.unavailable`. */
		onerror: (code: string) => void;
	}

	let { onscan, onerror }: Props = $props();

	/** Longest side of the frame handed to the decoder; bigger frames cost time and gain nothing. */
	const MAX_SIDE = 640;
	const FRAME_MS = 120;

	let video: HTMLVideoElement;
	let stream: MediaStream | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let canvas: HTMLCanvasElement | undefined;
	let decode: ((img: { width: number; height: number; data: Uint8ClampedArray }) => string) | undefined;
	/** Bumped on every stop, so a camera request that resolves late cannot start a stopped scanner. */
	let run = 0;
	let done = false;

	function stop() {
		run++;
		clearTimeout(timer);
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
		if (video) video.srcObject = null;
	}

	async function start() {
		const mine = ++run;
		if (!navigator.mediaDevices?.getUserMedia) return onerror('camera.unavailable');
		let s: MediaStream;
		try {
			s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
		} catch (e) {
			if (mine === run) onerror(cameraErrorCode(e));
			return;
		}
		if (mine !== run) {
			s.getTracks().forEach((t) => t.stop());
			return;
		}
		stream = s;
		video.srcObject = s;
		try {
			await video.play();
			decode ??= (await import('qr/decode.js')).default;
		} catch {
			if (mine === run) {
				stop();
				onerror('camera.unavailable');
			}
			return;
		}
		if (mine === run) tick(mine);
	}

	function tick(mine: number) {
		if (mine !== run || done) return;
		const text = readFrame();
		if (text !== null) {
			done = true;
			stop();
			onscan(text);
			return;
		}
		timer = setTimeout(() => tick(mine), FRAME_MS);
	}

	function readFrame(): string | null {
		if (!video.videoWidth || !video.videoHeight || !decode) return null;
		const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
		const w = Math.round(video.videoWidth * scale);
		const h = Math.round(video.videoHeight * scale);
		canvas ??= document.createElement('canvas');
		canvas.width = w;
		canvas.height = h;
		const ctx = canvas.getContext('2d', { willReadFrequently: true });
		if (!ctx) return null;
		ctx.drawImage(video, 0, 0, w, h);
		try {
			return decode(ctx.getImageData(0, 0, w, h));
		} catch {
			return null; // no code in this frame
		}
	}

	// The camera must not run while the page is hidden.
	function onVisibility() {
		if (done) return;
		if (document.visibilityState === 'hidden') stop();
		else if (!stream) void start();
	}

	onMount(() => {
		void start();
		return stop;
	});
</script>

<svelte:document onvisibilitychange={onVisibility} />

<div class="relative aspect-square w-full overflow-hidden rounded-md border border-line-strong/70 bg-black">
	<video
		bind:this={video}
		class="size-full object-cover"
		playsinline
		muted
		aria-label={i18n.t('camera.title')}
	></video>
	<!-- Viewfinder: dimmed edges, four blue corner brackets and a slow sweep line. Always light-on-dark, whatever the theme. -->
	<div class="pointer-events-none absolute inset-0 [box-shadow:inset_0_0_60px_rgb(0_0_0/0.55)]" aria-hidden="true"></div>
	<div class="brackets animate-frame-pulse pointer-events-none absolute inset-9 [&::before]:inset-0 [&::before]:[--b:26px] [&::before]:[--c:#2bbdf0]" aria-hidden="true">
		<div class="absolute inset-x-0 top-0 bottom-0 overflow-hidden">
			<div class="animate-scan-sweep h-full w-full">
				<div class="h-px w-full bg-[#2bbdf0] shadow-[0_0_12px_2px_rgb(43_189_240/0.7)]"></div>
			</div>
		</div>
	</div>
</div>
