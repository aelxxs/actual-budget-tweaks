<script lang="ts">
	import SearchField from "@lib/components/SearchField.svelte";
	import Switch from "@lib/components/Switch.svelte";
	import { holdings, profitsBy } from "../lib/calculations";
	import { TYPE_LABELS } from "../lib/format";
	import { ownersInView, portfolio, positions, sales } from "../lib/store.svelte";
	import HoldingsTable from "./HoldingsTable.svelte";

	const { onOpen }: { onOpen: (assetId: string) => void } = $props();

	let query = $state("");
	let type = $state("");
	let archived = $state(false);

	const held = $derived(
		new Map(
			holdings(positions(), portfolio.data.assets, ownersInView()).map((h) => [h.assetId, h]),
		),
	);
	const profits = $derived(profitsBy("assetId", sales(), ownersInView()));
	const rows = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return portfolio.data.assets
			.filter(
				(a) =>
					(archived || !a.archived) &&
					(!type || a.type === type) &&
					[a.name, a.symbol, a.isin].some((text) => text.toLowerCase().includes(q)),
			)
			.map((asset) => ({
				asset,
				holding: held.get(asset.id) ?? {
					assetId: asset.id,
					quantity: 0,
					cost: 0,
					value: 0,
					positions: [],
				},
			}));
	});
</script>

<div class="abt-stack abt-gap-4">
	<div class="filters">
		<SearchField label="Search assets" bind:value={query} />
		<select class="abt-input" aria-label="Type" bind:value={type}>
			<option value="">All types</option>
			{#each Object.entries(TYPE_LABELS) as [value, label] (value)}
				<option {value}>{label}</option>
			{/each}
		</select>
		{#if portfolio.data.assets.some((a) => a.archived)}
			<label>
				<Switch checked={archived} onCheckedChange={(on) => (archived = on)} />
				Show archived
			</label>
		{/if}
	</div>
	{#if rows.length}
		<HoldingsTable {rows} {profits} {onOpen} />
	{:else}
		<p>No assets match.</p>
	{/if}
</div>

<style>
	.filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--abt-space-3);
		max-width: 620px;
	}
	label {
		display: inline-flex;
		align-items: center;
		gap: var(--abt-space-3);
		font-size: var(--abt-text-base);
	}
	p {
		margin: 0;
		color: var(--abt-muted);
	}
</style>
