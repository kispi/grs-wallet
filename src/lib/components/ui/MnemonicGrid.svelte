<script lang="ts">
	let { words }: { words: string[] } = $props();
</script>

<!-- Three columns on a narrow phone, four from 420px: the longest word is eight letters. -->
<ol class="grid grid-cols-3 gap-2 min-[420px]:grid-cols-4">
	{#each words as word, i (i)}
		<li class="flex min-w-0 items-baseline gap-2 rounded-xl border border-line bg-surface px-3 py-3 text-lg font-medium">
			<span class="w-5 shrink-0 text-right text-sm text-muted">{i + 1}</span>
			<span class="min-w-0 truncate">{word}</span>
		</li>
	{/each}
</ol>
