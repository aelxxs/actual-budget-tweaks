<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { formatDate } from "@lib/format/date-format.svelte";
	import { totalProfit, totals, type Profit } from "../lib/calculations";
	import { fmtPrice, fmtQuantity } from "../lib/format";
	import { baseCurrency, ownerName, portfolio } from "../lib/store.svelte";
	import type { Asset, Holding } from "../lib/types";
	import Result from "./Result.svelte";
	import Table, { type Column, type Sort } from "./Table.svelte";

	/** Assets with what's held of each; one that isn't held any more shows zeros. */
	const {
		rows,
		profits = new Map(),
		onOpen,
	}: {
		rows: { asset: Asset; holding: Holding }[];
		/** What sales made, per asset; its column only shows when there's something in it. */
		profits?: Map<string, Profit>;
		onOpen: (id: string) => void;
	} = $props();

	type Key = "name" | "quantity" | "price" | "cost" | "value" | "result" | "profit";
	const columns = $derived<Column<Key>[]>([
		{ key: "name", label: "Asset", sortable: true },
		{ key: "quantity", label: "Quantity", num: true, sortable: true },
		{ key: "price", label: "Price", num: true },
		{ key: "cost", label: "Paid", num: true, sortable: true },
		{ key: "value", label: "Value", num: true, sortable: true },
		{ key: "result", label: "Result", num: true, sortable: true },
		...(profits.size
			? [{ key: "profit" as const, label: "Profit on sales", num: true, sortable: true }]
			: []),
	]);
	let sort = $state<Sort<Key>>({ key: "value", down: true });

	type Row = { asset: Asset; holding: Holding };
	const sortValue = ({ asset, holding }: Row): number =>
		sort.key === "result"
			? holding.value - holding.cost
			: sort.key === "profit"
				? (profits.get(asset.id)?.result ?? 0)
				: sort.key === "quantity" || sort.key === "cost"
					? holding[sort.key]
					: holding.value;
	const sorted = $derived(
		[...rows].sort((a, b) => {
			const order =
				sort.key === "name"
					? a.asset.name.localeCompare(b.asset.name)
					: sortValue(a) - sortValue(b);
			return sort.down ? -order : order;
		}),
	);
	const owners = (holding: Holding) =>
		[...new Set(holding.positions.map((p) => p.ownerId))].map(ownerName).join(", ");
	const base = $derived(baseCurrency());
	const sums = $derived(totals(rows.map((row) => row.holding)));
	const profitSums = $derived(totalProfit(rows.flatMap((row) => profits.get(row.asset.id) ?? [])));
</script>

<Table {columns} bind:sort label="Assets">
	{#each sorted as { asset, holding } (asset.id)}
		<tr>
			<td>
				<button type="button" class="name" onclick={() => onOpen(asset.id)}>{asset.name}</button>
				<span class="sub">
					{[
						asset.symbol,
						portfolio.data.owners.length && holding.positions.length ? owners(holding) : "",
						asset.archived ? "Archived" : "",
					]
						.filter(Boolean)
						.join(" · ")}
				</span>
			</td>
			<td class="num"><span class="abt-privacy-number">{fmtQuantity(holding.quantity)}</span></td>
			<td class="num">
				{fmtPrice(asset.price, asset.currency)}
				{#if asset.priceDate}<span class="sub">{formatDate(asset.priceDate)}</span>{/if}
			</td>
			<td class="num"><span class="abt-privacy-number">{fmtAmount(holding.cost, base)}</span></td>
			<td class="num"><span class="abt-privacy-number">{fmtAmount(holding.value, base)}</span></td>
			<td class="num">
				<Result result={holding.value - holding.cost} cost={holding.cost} currency={base} />
			</td>
			{#if profits.size}
				{@const profit = profits.get(asset.id)}
				<td class="num"
					>{#if profit}<Result {...profit} currency={base} />{/if}</td
				>
			{/if}
		</tr>
	{/each}
	{#snippet footer()}
		<tr>
			<td colspan="3">Total</td>
			<td class="num"><span class="abt-privacy-number">{fmtAmount(sums.cost, base)}</span></td>
			<td class="num"><span class="abt-privacy-number">{fmtAmount(sums.value, base)}</span></td>
			<td class="num"><Result result={sums.result} cost={sums.cost} currency={base} /></td>
			{#if profits.size}
				<td class="num"><Result {...profitSums} currency={base} /></td>
			{/if}
		</tr>
	{/snippet}
</Table>
