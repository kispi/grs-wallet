<script lang="ts">
	import { onMount } from 'svelte';
	import { i18n } from '#lib/i18n.svelte.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Create from '#lib/components/onboarding/Create.svelte';
	import Restore from '#lib/components/onboarding/Restore.svelte';
	import Welcome from '#lib/components/onboarding/Welcome.svelte';
	import Button from '#lib/components/ui/Button.svelte';

	let screen = $state<'welcome' | 'create' | 'restore'>('welcome');
	/** Set when the saved wallet cannot be read. */
	let failure = $state<unknown>(null);

	onMount(() => {
		// `init()` loads the settings first, so the stored or browser language is in place before anything shows.
		wallet.init().catch((e: unknown) => {
			failure = e instanceof Error && e.message === 'wallet.corrupt' ? 'wallet.corrupt' : e;
		});
	});
</script>

{#if failure !== null && wallet.phase !== 'ready'}
	{#if screen === 'restore'}
		<Restore replacing onback={() => (screen = 'welcome')} />
	{:else}
		<main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5">
			<p class="text-xl" role="alert">{i18n.error(failure)}</p>
			{#if failure === 'wallet.corrupt'}
				<Button onclick={() => (screen = 'restore')}>{i18n.t('onboarding.restore')}</Button>
			{/if}
		</main>
	{/if}
{:else if wallet.phase === 'empty'}
	{#if screen === 'create'}
		<Create onback={() => (screen = 'welcome')} />
	{:else if screen === 'restore'}
		<Restore onback={() => (screen = 'welcome')} />
	{:else}
		<Welcome oncreate={() => (screen = 'create')} onrestore={() => (screen = 'restore')} />
	{/if}
{:else if wallet.phase === 'ready'}
	<!-- The home screen replaces this placeholder. -->
	<main class="p-6">
		<h1 class="text-2xl font-semibold">{i18n.t('app.name')}</h1>
	</main>
{/if}
