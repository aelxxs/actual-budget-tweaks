<script lang="ts">
	/**
	 * A formula field that shows queries and named values as chips until it's focused, then the
	 * text, with suggestions for the word being typed.
	 */
	let {
		value = $bindable(),
		label,
		placeholder = "",
		names = [],
		queries = [],
	}: {
		value: string;
		label: string;
		placeholder?: string;
		names?: string[];
		queries?: string[];
	} = $props();

	type Token =
		| { kind: "query"; text: string; count: boolean }
		| { kind: "name"; text: string }
		| { kind: "text"; text: string };

	const TOKEN =
		/QUERY(_COUNT)?\(\s*"((?:[^"]|"")*)"\s*\)|"(?:[^"]|"")*"?|[A-Za-z_][A-Za-z0-9_]*|\s+|[^\sA-Za-z_"]+/gi;

	const tokens = $derived.by((): Token[] =>
		[...value.matchAll(TOKEN)].map((m) => {
			if (m[2] !== undefined) {
				return { kind: "query", text: m[2].replaceAll('""', '"'), count: !!m[1] };
			}
			return names.includes(m[0]) ? { kind: "name", text: m[0] } : { kind: "text", text: m[0] };
		}),
	);

	let input = $state<HTMLInputElement>();
	let focused = $state(false);
	let caret = $state(0);
	let active = $state(0);

	const typed = $derived(value.slice(0, caret).match(/[A-Za-z_][A-Za-z0-9_]*$/)?.[0] ?? "");
	type Option = { kind: "name" | "query"; text: string; insert: string };
	const options = $derived.by((): Option[] => {
		if (!focused || (!typed && value.trim())) {
			return [];
		}
		const word = typed.toLowerCase();
		const all: Option[] = [
			...names.map((text) => ({ kind: "name" as const, text, insert: text })),
			...queries.map((text) => ({
				kind: "query" as const,
				text,
				insert: `QUERY("${text.replaceAll('"', '""')}")`,
			})),
		];
		return all.filter((o) => o.text.toLowerCase().startsWith(word) && o.insert !== typed);
	});
	$effect(() => {
		if (active >= options.length) {
			active = 0;
		}
	});

	function track() {
		caret = input?.selectionStart ?? value.length;
	}

	function choose(option: Option) {
		const start = caret - typed.length;
		value = value.slice(0, start) + option.insert + value.slice(caret);
		const at = start + option.insert.length;
		requestAnimationFrame(() => {
			input?.setSelectionRange(at, at);
			track();
		});
	}

	function keydown(e: KeyboardEvent) {
		if (!options.length) {
			return;
		}
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			const step = e.key === "ArrowDown" ? 1 : -1;
			active = (active + step + options.length) % options.length;
		} else if (
			(e.key === "Enter" && !value.trim()) ||
			((e.key === "Enter" || e.key === "Tab") && typed)
		) {
			e.preventDefault();
			choose(options[active]);
		} else if (e.key === "Escape") {
			e.preventDefault();
			input?.blur();
		}
	}
</script>

<div class="expr" class:chipped={!focused && !!value.trim()}>
	<input
		bind:this={input}
		class="abt-input"
		aria-label={label}
		{placeholder}
		spellcheck="false"
		autocomplete="off"
		bind:value
		onfocus={() => {
			focused = true;
			track();
		}}
		onblur={() => (focused = false)}
		oninput={track}
		onkeyup={track}
		onclick={track}
		onkeydown={keydown}
	/>
	{#if !focused && value.trim()}
		<div class="chips" aria-hidden="true">
			{#each tokens as token, i (i)}
				{#if token.kind === "query"}
					<span class="chip"
						>{token.text}{#if token.count}<span class="count">count</span>{/if}</span
					>
				{:else if token.kind === "name"}
					<span class="chip name">{token.text}</span>
				{:else if token.text.trim()}
					<span class="op">{token.text}</span>
				{:else}
					<span class="gap"></span>
				{/if}
			{/each}
		</div>
	{/if}
	{#if options.length}
		<div class="abt-popover menu" role="listbox" aria-label="Suggestions for {label}">
			{#each options as option, i (option.kind + option.text)}
				<button
					type="button"
					role="option"
					aria-selected={i === active}
					tabindex="-1"
					onmousedown={(e) => {
						e.preventDefault();
						choose(option);
					}}
				>
					<span class="chip" class:name={option.kind === "name"}>{option.text}</span>
					<span class="kind">{option.kind === "name" ? "Value" : "Query"}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.expr {
		position: relative;
		flex: 1;
		min-width: 120px; /* raw: a field stays wide enough to type in */
	}
	input {
		width: 100%;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace; /* raw: code */
	}
	.chipped input {
		color: transparent;
	}
	.chips {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		gap: var(--abt-space-1);
		padding: 0 var(--abt-space-3);
		overflow: hidden;
		pointer-events: none;
		white-space: nowrap;
		mask-image: linear-gradient(to left, transparent, black var(--abt-space-5));
	}
	.chip {
		display: inline-flex;
		align-items: baseline;
		gap: var(--abt-space-2);
		padding: 0 var(--abt-space-3);
		border-radius: var(--abt-radius-sm);
		background: var(--abt-fill);
		font-size: var(--abt-text-base);
		line-height: 1.6;
	}
	.chip.name {
		background: var(--abt-selected-bg);
		color: var(--abt-selected-fg);
	}
	.count,
	.kind {
		color: var(--abt-muted);
		font-size: var(--abt-text-sm);
	}
	.op {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace; /* raw: code */
		font-size: var(--abt-text-base);
		color: var(--abt-muted);
	}
	.gap {
		width: var(--abt-space-1);
	}
	.menu {
		position: absolute;
		top: calc(100% + var(--abt-space-2));
		left: 0;
		z-index: 5;
		display: flex;
		flex-direction: column;
		min-width: 180px; /* raw: room for a query's name */
		max-height: 220px; /* raw: a handful of suggestions */
		overflow-y: auto;
		padding: var(--abt-space-2);
	}
	.menu button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--abt-space-4);
		padding: var(--abt-space-2) var(--abt-space-3);
		border: 0;
		border-radius: var(--abt-radius-sm);
		background: none;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.menu button[aria-selected="true"],
	.menu button:hover {
		background: var(--abt-fill);
	}
</style>
