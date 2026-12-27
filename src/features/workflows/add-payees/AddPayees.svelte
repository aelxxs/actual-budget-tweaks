<script lang="ts">
	import Dialog from "@lib/components/Dialog.svelte";
	import { invalidateQueries, notify, query, send } from "@lib/actual/actual-api";
	import type { Payee } from "@lib/types/actual-schema";
	import { Plus } from "@lucide/svelte";
	import { newPayeeNames } from "./names";

	let open = $state(false);
	let busy = $state(false);
	let text = $state("");
	let existing = $state<string[]>([]);

	const plan = $derived(newPayeeNames(text, existing));

	async function show() {
		text = "";
		open = true;
		const payees = await query<Pick<Payee, "name" | "transfer_acct">[]>("payees", {
			select: ["name", "transfer_acct"],
		});
		existing = payees.filter((p) => !p.transfer_acct && p.name).map((p) => p.name!);
	}

	async function add() {
		const { add: names, skipped } = plan;
		if (busy || names.length === 0) {
			return;
		}
		busy = true;
		let added = 0;
		try {
			for (const name of names) {
				await send("payee-create", { name });
				added++;
			}
		} finally {
			busy = false;
			open = false;
			invalidateQueries(["payees"]);
		}
		const parts = [`Added ${added} ${added === 1 ? "payee" : "payees"}`];
		if (skipped > 0) {
			parts.push(`skipped ${skipped} already listed`);
		}
		void notify({ message: parts.join(", ") + "." });
	}
</script>

<button type="button" class="abt-btn" onclick={show}>
	<Plus size={14} strokeWidth={1.75} />Add payees
</button>

{#if open}
	<Dialog title="Add payees" {busy} onClose={() => (open = false)}>
		<label class="ap abt-stack">
			<span class="ap__hint">One name per line. Names already in the list are skipped.</span>
			<!-- svelte-ignore a11y_autofocus -->
			<textarea
				class="abt-input ap__names"
				rows="8"
				autofocus
				disabled={busy}
				bind:value={text}
				onkeydown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && void add()}></textarea>
		</label>
		{#snippet footer()}
			{#if plan.skipped > 0}
				<span class="ap__skipped">{plan.skipped} already listed</span>
			{/if}
			<button
				type="button"
				class="abt-btn abt-btn--ghost"
				disabled={busy}
				onclick={() => (open = false)}>Cancel</button
			>
			<button
				type="button"
				class="abt-btn abt-tone-accent"
				disabled={busy || plan.add.length === 0}
				onclick={add}
			>
				{plan.add.length > 1 ? `Add ${plan.add.length} payees` : "Add payee"}
			</button>
		{/snippet}
	</Dialog>
{/if}

<style>
	.ap {
		gap: var(--abt-space-3);
		width: 360px; /* raw: the dialog's width */
		max-width: 100%;
	}
	.ap__hint,
	.ap__skipped {
		color: var(--abt-muted);
		font-size: var(--abt-text-sm);
	}
	.ap__skipped {
		margin-right: auto;
	}
	.ap__names {
		height: auto;
		padding: var(--abt-space-2) var(--abt-space-3);
		resize: vertical;
		line-height: 1.5;
	}
</style>
