<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import MarkHalo from '#lib/components/ui/MarkHalo.svelte';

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
		<MarkHalo class="animate-rise-in mb-4 size-44 max-[360px]:size-32 [@media(max-height:620px)]:size-28" />
		<h1 class="text-4xl font-bold tracking-tight">{i18n.t('onboarding.welcome')}</h1>
		<span class="h-[3px] w-12 bg-accent shadow-[0_0_12px_var(--accent)]" aria-hidden="true"></span>
		<p class="text-xl text-muted">{i18n.t('onboarding.tagline')}</p>
	</main>
	<footer class="flex flex-col gap-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
		<Button onclick={oncreate}>{i18n.t('onboarding.create')}</Button>
		<Button variant="secondary" onclick={onrestore}>{i18n.t('onboarding.restore')}</Button>
	</footer>
</div>
