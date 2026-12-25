<script lang="ts">
	import { i18n, type Locale } from '#lib/i18n.svelte.js';
	import { CHAIN_IDS } from '#lib/chains.js';
	import Button from '#lib/components/ui/Button.svelte';
	import CoinMark from '#lib/components/ui/CoinMark.svelte';
	import MarkHalo from '#lib/components/ui/MarkHalo.svelte';
	import Segmented from '#lib/components/ui/Segmented.svelte';

	let { oncreate, onrestore }: { oncreate: () => void; onrestore: () => void } = $props();

	const LOCALES: { value: Locale; label: string }[] = $derived([
		{ value: 'ko', label: i18n.t('settings.languageKo') },
		{ value: 'en', label: i18n.t('settings.languageEn') }
	]);
</script>

<div class="animate-fade-in mx-auto flex w-full max-w-md flex-1 shrink-0 flex-col px-4">
	<header class="flex h-16 items-center justify-end">
		<Segmented class="w-44" label={i18n.t('settings.language')} options={LOCALES} value={i18n.locale} onselect={(l) => i18n.setLocale(l)} />
	</header>
	<main class="flex flex-1 flex-col items-center justify-center gap-3 pb-6 text-center">
		<MarkHalo class="animate-rise-in mb-6 size-44 max-[360px]:size-32 [@media(max-height:620px)]:size-28" />
		<h1 class="text-[2rem] leading-tight font-bold tracking-tight">{i18n.t('app.name')}</h1>
		<p class="max-w-xs text-lg text-muted">{i18n.t('onboarding.tagline')}</p>
		<div class="mt-2 flex gap-3">
			{#each CHAIN_IDS as id (id)}<CoinMark coin={id} class="size-8" />{/each}
		</div>
	</main>
	<footer class="flex flex-col gap-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
		<Button onclick={oncreate}>{i18n.t('onboarding.create')}</Button>
		<Button variant="secondary" onclick={onrestore}>{i18n.t('onboarding.restore')}</Button>
	</footer>
</div>
