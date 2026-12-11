<script lang="ts">
	let { words }: { words: string[] } = $props();
</script>

<!--
	Every word is shown in full, never cut off: a person has to be able to write it down. Two columns on a narrow
	phone, three from 420px, four from 640px. At 320px a column is about 140px wide, enough for an index and an
	eight-letter word (the longest in BIP39) at text-base.
-->
<ol class="grid grid-cols-2 gap-2 min-[420px]:grid-cols-3 min-[640px]:grid-cols-4">
	{#each words as word, i (i)}
		<li class="flex min-w-0 items-baseline gap-2 rounded-xl border border-line bg-surface px-3 py-3 text-base font-medium">
			<span class="w-5 shrink-0 text-right text-sm text-muted">{i + 1}</span>
			<span class="min-w-0 break-all">{word}</span>
		</li>
	{/each}
</ol>
