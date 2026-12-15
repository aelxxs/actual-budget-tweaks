<script lang="ts">
	import type { Snippet } from "svelte";

	/** A form field: its label, the control, and a hint or what's wrong with it. */
	const {
		label,
		hint,
		error,
		wide = false,
		children,
	}: {
		label: string;
		hint?: string;
		error?: string | null;
		/** Spans the form's full width. */
		wide?: boolean;
		children: Snippet;
	} = $props();
</script>

<label class="field" class:wide>
	<span class="field__label">{label}</span>
	{@render children()}
	{#if error}
		<span class="field__error" role="alert">{error}</span>
	{:else if hint}
		<span class="field__hint">{hint}</span>
	{/if}
</label>

<style>
	.field {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-2);
		min-width: 0;
	}
	.field.wide {
		grid-column: 1 / -1;
	}
	.field__label {
		font-size: var(--abt-text-sm);
		font-weight: 500;
		color: var(--abt-muted);
	}
	.field__hint,
	.field__error {
		font-size: var(--abt-text-sm);
		color: var(--abt-muted);
	}
	.field__error {
		color: var(--color-errorText);
	}
	.field :global(.abt-input) {
		width: 100%;
	}
</style>
