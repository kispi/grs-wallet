<script lang="ts">
	import { onDestroy } from 'svelte';
	import { backStack } from '#lib/backStack.js';
	import { i18n } from '#lib/i18n.svelte.js';
	import { generateMnemonic } from '#lib/grs/keys.js';
	import { wallet } from '#lib/wallet/wallet.svelte.js';
	import Button from '#lib/components/ui/Button.svelte';
	import Field from '#lib/components/ui/Field.svelte';
	import MnemonicGrid from '#lib/components/ui/MnemonicGrid.svelte';
	import PasswordStep from './PasswordStep.svelte';
	import Screen from './Screen.svelte';
	import { checkQuiz, pickQuizPositions, QUIZ_SIZE } from './quiz.js';

	let { onback }: { onback: () => void } = $props();

	// The phrase lives only here: not in a store, storage, the URL or history. The reference is released when the
	// wallet is created or the screen goes away; JavaScript cannot scrub the string from memory, so that is all we can do.
	let mnemonic = $state(generateMnemonic());
	const words = $derived(mnemonic.split(' '));
	const positions = pickQuizPositions(Math.random);

	let step = $state<'words' | 'quiz' | 'password'>('words');
	/** Which way the next screen slides in. */
	let direction = $state<'forward' | 'back'>('forward');
	function go(next: typeof step, dir: 'forward' | 'back' = 'forward') {
		direction = dir;
		step = next;
	}
	let saved = $state(false);
	let answers = $state<string[]>(Array.from({ length: QUIZ_SIZE }, () => ''));
	let wrong = $state<boolean[]>([]);
	let busy = $state(false);
	let createError = $state('');

	/** One step back, for the on-screen button and the system Back alike. Refused while the wallet is being created. */
	function back(): boolean | void {
		if (busy) return false;
		if (step === 'password') go('quiz', 'back');
		else if (step === 'quiz') go('words', 'back');
		else onback();
	}

	// Back steps through the flow instead of leaving the page.
	$effect(() => backStack.push({ onBack: back }));

	onDestroy(() => {
		mnemonic = '';
		answers = [];
	});

	function submitQuiz() {
		wrong = checkQuiz(mnemonic, positions, answers).map((ok) => !ok);
		if (!wrong.some(Boolean)) go('password');
	}

	async function create(password: string) {
		if (busy) return;
		busy = true;
		createError = '';
		try {
			await wallet.create(mnemonic, password);
			mnemonic = '';
			answers = [];
			// The page switches away once the wallet is ready, which unmounts this screen.
		} catch (e) {
			createError = i18n.error(e);
			busy = false;
		}
	}
</script>

{#if step === 'words'}
	<Screen
		title={i18n.t('onboarding.mnemonicTitle')}
		caption={i18n.t('onboarding.createStepWords')}
		onback={back}
		{direction}
		onsubmit={() => saved && go('quiz')}
	>
		<MnemonicGrid {words} />
		<div class="flex flex-col gap-2 rounded-2xl bg-warning/12 p-4 text-base">
			<p class="font-semibold">{i18n.t('onboarding.mnemonicWarning')}</p>
			<p>{i18n.t('onboarding.mnemonicNever')}</p>
			<p>{i18n.t('onboarding.mnemonicLost')}</p>
		</div>
		<label class="flex min-h-12 items-center gap-3 rounded-2xl bg-card p-3 text-base font-medium shadow-card">
			<input type="checkbox" class="size-6 accent-accent" bind:checked={saved} />
			{i18n.t('onboarding.mnemonicSaved')}
		</label>
		{#snippet footer()}
			<Button type="submit" disabled={!saved}>{i18n.t('common.next')}</Button>
		{/snippet}
	</Screen>
{:else if step === 'quiz'}
	<Screen
		title={i18n.t('onboarding.quizTitle')}
		caption={i18n.t('onboarding.createStepQuiz')}
		onback={back}
		{direction}
		onsubmit={submitQuiz}
	>
		<p class="text-lg text-muted">{i18n.t('onboarding.mnemonicCheck')}</p>
		<div class="flex flex-col">
			{#each positions as position, i (position)}
				<Field
					label={i18n.t('onboarding.wordNumber', { number: position + 1 })}
					autocomplete="off"
					autocapitalize="none"
					autocorrect="off"
					spellcheck={false}
					error={wrong[i] ? i18n.t('onboarding.quizWrong') : ''}
					bind:value={answers[i]}
					oninput={() => (wrong[i] = false)}
				/>
			{/each}
		</div>
		{#snippet footer()}
			<Button type="submit" disabled={answers.some((a) => !a.trim())}>{i18n.t('common.next')}</Button>
		{/snippet}
	</Screen>
{:else}
	<PasswordStep
		caption={i18n.t('onboarding.createStepPassword')}
		submitLabel={i18n.t('onboarding.create')}
		{busy}
		error={createError}
		onback={back}
		{direction}
		onsubmit={create}
	/>
{/if}
