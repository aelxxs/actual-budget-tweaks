<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { valueOf } from "../lib/calculations";
	import { TYPE_LABELS, fmtShare } from "../lib/format";
	import { baseCurrency, ownerName, portfolio } from "../lib/store.svelte";
	import type { Holding } from "../lib/types";

	/** How the value divides, as one bar and its legend. */
	const { list }: { list: Holding[] } = $props();

	type By = "asset" | "type" | "account" | "owner";
	let by = $state<By>("asset");
	const choices = $derived<{ value: By; label: string }[]>([
		{ value: "asset", label: "Asset" },
		{ value: "type", label: "Type" },
		{ value: "account", label: "Account" },
		...(portfolio.data.owners.length ? [{ value: "owner" as const, label: "Owner" }] : []),
	]);

	// As many as there are chart colours; the rest share a neutral part.
	const MAX_PARTS = 9;

	const parts = $derived.by(() => {
		const { assets, accounts } = portfolio.data;
		const found = new Map<string, { id: string; name: string; value: number }>();
		for (const holding of list) {
			const asset = assets.find((a) => a.id === holding.assetId);
			if (!asset) {
				continue;
			}
			for (const position of holding.positions) {
				const [id, name] =
					by === "asset"
						? [asset.id, asset.name]
						: by === "type"
							? [asset.type, TYPE_LABELS[asset.type]]
							: by === "account"
								? [
										position.accountId,
										accounts.find((a) => a.id === position.accountId)?.name ?? "Unknown account",
									]
								: [position.ownerId, ownerName(position.ownerId)];
				const part = found.get(id) ?? { id, name, value: 0 };
				part.value += valueOf(position, asset);
				found.set(id, part);
			}
		}
		const sorted = [...found.values()].filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
		const shown = sorted.length > MAX_PARTS ? sorted.slice(0, MAX_PARTS - 1) : sorted;
		const rest = sorted.slice(shown.length).reduce((total, p) => total + p.value, 0);
		return [
			...shown.map((p, i) => ({ ...p, color: `var(--color-chartQual${i + 1})` })),
			...(rest
				? [{ id: "rest", name: "Everything else", value: rest, color: "var(--abt-ink-5)" }]
				: []),
		];
	});
	const total = $derived(parts.reduce((sum, p) => sum + p.value, 0));
</script>

<section class="abt-card abt-stack abt-gap-4">
	<div class="abt-repel">
		<h3>Allocation</h3>
		<div class="abt-seg abt-seg--sm" role="group" aria-label="Divide by">
			{#each choices as choice (choice.value)}
				<button type="button" aria-pressed={by === choice.value} onclick={() => (by = choice.value)}
					>{choice.label}</button
				>
			{/each}
		</div>
	</div>
	{#if total > 0}
		<div class="bar" aria-hidden="true">
			{#each parts as part (part.id)}
				<span
					style:flex-grow={part.value / total}
					style:background={part.color}
					title="{part.name}: {fmtShare(part.value / total)}"
				></span>
			{/each}
		</div>
		<ul>
			{#each parts as part (part.id)}
				<li>
					<span class="swatch" style:background={part.color} aria-hidden="true"></span>
					<span class="part">{part.name}</span>
					<span class="abt-num abt-privacy-number">{fmtAmount(part.value, baseCurrency())}</span>
					<span class="abt-num share">{fmtShare(part.value / total)}</span>
				</li>
			{/each}
		</ul>
	{:else}
		<p>Nothing to divide yet.</p>
	{/if}
</section>

<style>
	h3 {
		margin: 0;
		font-size: var(--abt-text-lg);
		font-weight: 600;
	}
	p {
		margin: 0;
		color: var(--abt-muted);
	}
	.bar {
		display: flex;
		gap: var(--abt-space-1);
		height: 14px;
	}
	.bar span {
		flex-basis: 0;
		min-width: 2px;
		border-radius: 2px;
	}
	ul {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-3);
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: var(--abt-text-md);
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--abt-space-3);
	}
	.swatch {
		flex-shrink: 0;
		width: 8px;
		height: 8px;
		border-radius: 2px;
	}
	.part {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.share {
		width: 52px;
		text-align: right;
		color: var(--abt-muted);
	}
</style>
