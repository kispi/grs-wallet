<script lang="ts">
	import { i18n } from '#lib/i18n.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';

	let { oncreate, onrestore }: { oncreate: () => void; onrestore: () => void } = $props();
</script>

<div class="mx-auto flex w-full max-w-md flex-1 shrink-0 flex-col px-5">
	<header class="flex h-16 items-center justify-end gap-1">
		<button
			type="button"
			class="min-h-12 rounded-xl px-3 text-base font-medium {i18n.locale === 'ko' ? 'text-fg' : 'text-muted'}"
			aria-pressed={i18n.locale === 'ko'}
			onclick={() => i18n.setLocale('ko')}
		>
			{i18n.t('settings.languageKo')}
		</button>
		<button
			type="button"
			class="min-h-12 rounded-xl px-3 text-base font-medium {i18n.locale === 'en' ? 'text-fg' : 'text-muted'}"
			aria-pressed={i18n.locale === 'en'}
			onclick={() => i18n.setLocale('en')}
		>
			{i18n.t('settings.languageEn')}
		</button>
	</header>
	<main class="flex flex-1 flex-col justify-center gap-3 pb-6">
		<h1 class="text-4xl font-bold">{i18n.t('onboarding.welcome')}</h1>
		<p class="text-xl text-muted">{i18n.t('onboarding.tagline')}</p>
	</main>
	<footer class="flex flex-col gap-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
		<Button onclick={oncreate}>{i18n.t('onboarding.create')}</Button>
		<Button variant="secondary" onclick={onrestore}>{i18n.t('onboarding.restore')}</Button>
	</footer>
</div>
