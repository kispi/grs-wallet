<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';

	let { oncreate, onrestore }: { oncreate: () => void; onrestore: () => void } = $props();
</script>

<div class="mx-auto flex w-full max-w-md flex-1 shrink-0 flex-col px-5">
	<header class="flex h-16 items-center justify-end">
		<div class="flex rounded-lg border border-line-strong/60 bg-surface-2 p-0.5">
			<button
				type="button"
				class="min-h-11 rounded-md px-4 text-sm font-semibold tx-btn transition-colors {i18n.locale === 'ko' ? 'bg-accent-soft text-accent' : 'text-muted'}"
				aria-pressed={i18n.locale === 'ko'}
				onclick={() => i18n.setLocale('ko')}
			>
				{i18n.t('settings.languageKo')}
			</button>
			<button
				type="button"
				class="min-h-11 rounded-md px-4 text-sm font-semibold tx-btn transition-colors {i18n.locale === 'en' ? 'bg-accent-soft text-accent' : 'text-muted'}"
				aria-pressed={i18n.locale === 'en'}
				onclick={() => i18n.setLocale('en')}
			>
				{i18n.t('settings.languageEn')}
			</button>
		</div>
	</header>
	<main class="flex flex-1 flex-col justify-center gap-4 pb-6">
		<!-- Original emblem: an open ring, a slow outer orbit, crosshair ticks and a notched core. -->
		<svg viewBox="0 0 160 160" class="animate-rise-in mb-4 size-36 shrink-0 text-accent max-[360px]:size-28 [@media(max-height:620px)]:size-24" fill="none" aria-hidden="true">
			<g class="origin-center animate-orbit" stroke="currentColor" stroke-width="1" opacity="0.5">
				<circle cx="80" cy="80" r="74" stroke-dasharray="2 7" />
				<circle cx="80" cy="6" r="2.5" fill="currentColor" />
			</g>
			<circle cx="80" cy="80" r="54" stroke="currentColor" stroke-width="2" stroke-dasharray="268 71" stroke-linecap="butt" transform="rotate(-60 80 80)" />
			<path d="M80 14v14M80 132v14M14 80h14M132 80h14" stroke="currentColor" stroke-width="2" opacity="0.7" />
			<path d="M80 44 L112 62 V98 L80 116 L48 98 V62 Z" stroke="currentColor" stroke-width="1.5" opacity="0.55" />
			<path d="M80 62 L96 71 V89 L80 98 L64 89 V71 Z" fill="currentColor" style="filter: drop-shadow(0 0 10px currentColor)" />
			<path d="M80 71v18" stroke="var(--bg)" stroke-width="3" />
		</svg>
		<h1 class="text-4xl font-bold tracking-tight">{i18n.t('onboarding.welcome')}</h1>
		<span class="h-[3px] w-12 bg-accent shadow-[0_0_12px_var(--accent)]" aria-hidden="true"></span>
		<p class="text-xl text-muted">{i18n.t('onboarding.tagline')}</p>
	</main>
	<footer class="flex flex-col gap-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
		<Button onclick={oncreate}>{i18n.t('onboarding.create')}</Button>
		<Button variant="secondary" onclick={onrestore}>{i18n.t('onboarding.restore')}</Button>
	</footer>
</div>
