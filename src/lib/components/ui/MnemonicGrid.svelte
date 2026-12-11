<script lang="ts">
	let { words }: { words: string[] } = $props();
</script>

<!--
	Every word is shown in full, never cut off or wrapped: a person has to be able to write it down. The column
	count follows the width of the grid's own box (auto-fill), not the viewport, because the sheet that holds it is
	narrower than the screen. A cell is wide enough for the index plus the longest BIP39 words at text-base.
-->
<ol data-selectable class="grid grid-cols-[repeat(auto-fill,minmax(7.25rem,1fr))] gap-2">
	{#each words as word, i (i)}
		<li class="flex min-w-0 items-baseline gap-1.5 rounded-xl bg-card px-3 py-3 text-base font-medium shadow-card">
			<span class="num w-4 shrink-0 text-right text-sm tracking-normal text-muted">{i + 1}</span>
			<span class="whitespace-nowrap">{word}</span>
		</li>
	{/each}
</ol>
