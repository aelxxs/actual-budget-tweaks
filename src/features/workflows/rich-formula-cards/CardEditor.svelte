<script lang="ts">
	import { onDestroy } from "svelte";
	import { readCode, writeCode } from "./code-editor";
	import { compileTemplate, decompileFormula } from "./template";
	import { type Model, emptyModel, newModel, readModel, unreadable, writeModel } from "./builder";
	import { loadForm, saveForm } from "./forms";
	import { formulaPage } from "./page.svelte";
	import Builder from "./Builder.svelte";

	type Mode = "builder" | "formula";

	/**
	 * `content` is the formula editor's text area; `onMode` shows it only for "formula".
	 * `widgetId` names the card, which keeps its Builder form.
	 */
	const {
		content,
		widgetId,
		onMode,
	}: { content: HTMLElement; widgetId: string; onMode: (mode: Mode) => void } = $props();

	const DELAY = 250;
	const SAVE_DELAY = 1000;

	/** The form for a formula's text, or null when it isn't a card the Builder can hold. */
	const formFor = (text: string) => (text.trim() ? readModel(text) : newModel());

	// svelte-ignore state_referenced_locally
	const initialCode = readCode(content) ?? "";
	const initial = decompileFormula(initialCode) ?? "";

	/** The Builder's form; null when the formula has parts it can't hold. */
	let form = $state<Model | null>(formFor(initial));
	/** What in the formula the Builder can't show, when it can't. */
	let problem = $state(unreadable(initial) ?? "");
	// svelte-ignore state_referenced_locally
	let mode = $state<Mode>(form ? "builder" : "formula");
	let error = $state<string | null>(null);
	let loaded = $state(false);
	/** The form as last written out, so only a change writes the formula. */
	// svelte-ignore state_referenced_locally
	let written = form ? JSON.stringify($state.snapshot(form)) : "";
	let timer: ReturnType<typeof setTimeout> | undefined;
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => onMode(mode));

	// svelte-ignore state_referenced_locally
	void loadForm(widgetId, initialCode).then((saved) => {
		if (saved) {
			form = { ...emptyModel(), ...saved };
			written = JSON.stringify($state.snapshot(form));
			mode = "builder";
		}
		loaded = true;
	});

	function pick(next: Mode) {
		if (next === mode) {
			return;
		}
		if (next === "builder") {
			const code = readCode(content);
			if (code === null) {
				error = "Couldn't read the formula.";
				return;
			}
			const text = decompileFormula(code) ?? "";
			// The form stays as it was unless the formula changed under it.
			if (!form || writeModel(form) !== text.trim()) {
				form = formFor(text);
				problem = unreadable(text) ?? "";
				written = form ? JSON.stringify($state.snapshot(form)) : "";
			}
		}
		clearTimeout(timer);
		error = null;
		mode = next;
	}

	function compile(model: Model) {
		clearTimeout(timer);
		timer = setTimeout(() => {
			const compiled = compileTemplate(writeModel(model));
			error = compiled.error;
			if (compiled.formula === null) {
				return;
			}
			writeCode(content, compiled.formula);
			const formula = compiled.formula;
			clearTimeout(saveTimer);
			saveTimer = setTimeout(() => void saveForm(widgetId, model, formula), SAVE_DELAY);
		}, DELAY);
	}

	$effect(() => {
		if (mode !== "builder" || !form) {
			return;
		}
		const snapshot = $state.snapshot(form);
		const json = JSON.stringify(snapshot);
		if (json !== written) {
			written = json;
			compile(snapshot);
		}
	});

	onDestroy(() => {
		clearTimeout(timer);
		clearTimeout(saveTimer);
	});
</script>

<div class="editor">
	<div class="abt-seg abt-seg--sm" role="group" aria-label="Edit as">
		<button type="button" aria-pressed={mode === "builder"} onclick={() => pick("builder")}
			>Builder</button
		>
		<button type="button" aria-pressed={mode === "formula"} onclick={() => pick("formula")}
			>Formula</button
		>
	</div>
	{#if mode === "builder" && loaded}
		{#if form}
			<Builder model={form} queries={formulaPage.queries} />
		{:else}
			<p class="hint">
				{problem || "This formula has parts the Builder can't show."} Keep editing it in Formula, or start
				a new card here, which replaces it.
			</p>
			<button type="button" class="abt-btn abt-btn--sm" onclick={() => (form = newModel())}
				>Start a new card</button
			>
		{/if}
	{/if}
	{#if error}
		<p class="hint error">{error}</p>
	{/if}
</div>

<style>
	.editor {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--abt-space-4);
		margin-bottom: var(--abt-space-3);
	}
	.hint {
		margin: 0;
		color: var(--abt-muted);
		font-size: var(--abt-text-sm);
	}
	.hint.error {
		color: var(--color-errorText);
	}
</style>
