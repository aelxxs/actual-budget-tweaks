<script lang="ts">
	import Dialog from "@lib/components/Dialog.svelte";
	import { createLogger } from "@lib/logger";
	import type { Snippet } from "svelte";

	const log = createLogger("portfolio");

	/** A dialog around a two-column form that saves, then closes. */
	const {
		title,
		submitLabel = "Save",
		danger = false,
		valid = true,
		onSubmit,
		onClose,
		children,
	}: {
		title: string;
		submitLabel?: string;
		danger?: boolean;
		valid?: boolean;
		onSubmit: () => Promise<void>;
		onClose: () => void;
		children: Snippet;
	} = $props();

	const formId = `abt-pf-${Math.random().toString(36).slice(2, 8)}`;
	let busy = $state(false);
	let failed = $state(false);

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		if (busy || !valid) {
			return;
		}
		busy = true;
		failed = false;
		try {
			await onSubmit();
			onClose();
		} catch (err) {
			log.error("failed to save", err);
			failed = true;
		} finally {
			busy = false;
		}
	}
</script>

<Dialog {title} alert={danger} {busy} class="abt-pf-dialog" {onClose}>
	<form id={formId} class="abt-dialog__body form" onsubmit={submit} autocomplete="off">
		{@render children()}
		{#if failed}
			<p class="failed" role="alert">
				Couldn't save this to the budget. Nothing was closed; try again.
			</p>
		{/if}
	</form>
	{#snippet footer()}
		<button type="button" class="abt-btn" disabled={busy} onclick={onClose}>Cancel</button>
		<button
			type="submit"
			form={formId}
			class="abt-btn {danger ? 'abt-tone-danger' : 'abt-tone-accent'}"
			disabled={busy || !valid}
		>
			{busy ? "Saving…" : submitLabel}
		</button>
	{/snippet}
</Dialog>

<style>
	:global(.abt-pf-dialog) {
		--abt-dialog-w: 560px;
	}
	.form {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		align-items: start;
		gap: var(--abt-space-4);
		font-size: var(--abt-text-base);
	}
	.form :global(p) {
		grid-column: 1 / -1;
		margin: 0;
		line-height: 1.5;
	}
	.failed {
		color: var(--color-errorText);
	}
</style>
