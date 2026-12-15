<script lang="ts">
	import { replay } from "../lib/calculations";
	import type { ImportPlan } from "../lib/csv";
	import { portfolio, saveImport } from "../lib/store.svelte";
	import FormDialog from "./FormDialog.svelte";

	/** What an import would change, saved only once it's confirmed. */
	const { plan, onClose }: { plan: ImportPlan; onClose: () => void } = $props();

	const MAX_PROBLEMS = 8;
	const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	const names = (items: { name: string }[]) => items.map((item) => item.name).join(", ");

	const problems = $derived.by(() => {
		if (plan.problems.length) {
			return plan.problems;
		}
		const before = portfolio.data.transactions;
		const replaced = new Set(plan.transactions.map((tx) => tx.id));
		const already = new Set(replay(before).oversold);
		const after = [...before.filter((tx) => !replaced.has(tx.id)), ...plan.transactions];
		return replay(after)
			.oversold.filter((id) => !already.has(id))
			.map((id) =>
				plan.source.has(id)
					? `${plan.source.get(id)}: sells more than the owner holds in this account on that date.`
					: `The sale on ${before.find((tx) => tx.id === id)?.date} would sell more than was held.`,
			);
	});
	const changed = $derived({
		assets: plan.assets.length - plan.added.assets,
		transactions: plan.transactions.length - plan.added.transactions,
	});
	const lines = $derived(
		[
			plan.added.assets && `${count(plan.added.assets, "asset")} added`,
			changed.assets && `${count(changed.assets, "asset")} changed`,
			plan.added.transactions && `${count(plan.added.transactions, "transaction")} added`,
			changed.transactions && `${count(changed.transactions, "transaction")} changed`,
			plan.accounts.length &&
				`${count(plan.accounts.length, "new account")}: ${names(plan.accounts)}`,
			plan.owners.length && `${count(plan.owners.length, "new owner")}: ${names(plan.owners)}`,
			plan.unchanged && `${count(plan.unchanged, "row")} already in the portfolio, left as is`,
		].filter((line) => typeof line === "string"),
	);
	const empty = $derived(!plan.assets.length && !plan.transactions.length);
</script>

<FormDialog
	title="Import into the portfolio"
	submitLabel="Import"
	valid={!problems.length && !empty}
	onSubmit={() => saveImport(plan)}
	{onClose}
>
	{#if problems.length}
		<p role="alert">
			Nothing was imported. Correct {problems.length === 1 ? "this" : "these"} and choose the file again.
		</p>
		<ul class="problem">
			{#each problems.slice(0, MAX_PROBLEMS) as problem, i (i)}
				<li>{problem}</li>
			{/each}
			{#if problems.length > MAX_PROBLEMS}
				<li>And {problems.length - MAX_PROBLEMS} more.</li>
			{/if}
		</ul>
	{:else}
		{#if empty}
			<p>There's nothing new in this file.</p>
		{/if}
		<ul>
			{#each lines as line (line)}
				<li>{line}</li>
			{/each}
		</ul>
		{#if !empty}
			<p class="quiet">Nothing is deleted: records that aren't in the file stay as they are.</p>
		{/if}
	{/if}
</FormDialog>

<style>
	ul {
		grid-column: 1 / -1;
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-2);
		margin: 0;
		padding-left: var(--abt-space-5);
		line-height: 1.5;
	}
	.problem {
		color: var(--color-errorText);
	}
	.quiet {
		color: var(--abt-muted);
	}
</style>
