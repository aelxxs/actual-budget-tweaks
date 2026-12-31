<script lang="ts">
	import { loadCurrentBudgetId } from "@lib/actual/actual-api";
	import { onMount } from "svelte";
	import { loadNote, saveNote, watchNote } from "../note";

	let budgetId: string | undefined;
	let text = $state("");
	let ready = $state(false);
	let saved = "";
	let timer: ReturnType<typeof setTimeout> | undefined;

	function flush() {
		clearTimeout(timer);
		if (budgetId && text !== saved) {
			saved = text;
			void saveNote(budgetId, text);
		}
	}

	// Saves once typing pauses, and on close.
	function onInput() {
		clearTimeout(timer);
		timer = setTimeout(flush, 400);
	}

	onMount(() => {
		let stop: (() => void) | undefined;
		void loadCurrentBudgetId().then(async (id) => {
			budgetId = id;
			if (!id) {
				return;
			}
			text = saved = await loadNote(id);
			ready = true;
			stop = watchNote(id, (next) => {
				if (next !== saved) {
					text = saved = next;
				}
			});
		});
		return () => {
			flush();
			stop?.();
		};
	});

	const focus = (node: HTMLTextAreaElement) => {
		$effect(() => {
			if (ready) {
				node.focus();
				node.setSelectionRange(node.value.length, node.value.length);
			}
		});
	};
</script>

<textarea
	class="note"
	aria-label="Note"
	placeholder="Jot something down…"
	maxlength="5000"
	disabled={!ready}
	bind:value={text}
	oninput={onInput}
	onblur={flush}
	use:focus></textarea>

<style>
	.note {
		display: block;
		box-sizing: border-box;
		width: 280px;
		min-height: 120px;
		height: 200px;
		max-height: 70vh;
		margin: 0;
		padding: var(--abt-space-3) var(--abt-space-4);
		border: none;
		outline: none;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: var(--abt-text-base);
		line-height: 1.5;
		resize: vertical;
	}

	.note::placeholder {
		color: var(--abt-muted);
	}
</style>
