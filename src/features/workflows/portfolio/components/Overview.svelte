<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { formatDate } from "@lib/format/date-format.svelte";
	import { isoDaysAgo } from "@lib/format/months";
	import { holdings, profitsBy, scopeToOwners, totalProfit, totals } from "../lib/calculations";
	import { fmtShare } from "../lib/format";
	import { baseCurrency, ownersInView, portfolio, positions, sales } from "../lib/store.svelte";
	import Breakdown from "./Breakdown.svelte";
	import HoldingsTable from "./HoldingsTable.svelte";
	import Result from "./Result.svelte";
	import ValueChart from "./ValueChart.svelte";

	const { onOpen }: { onOpen: (assetId: string) => void } = $props();

	const base = $derived(baseCurrency());
	const list = $derived(holdings(positions(), portfolio.data.assets, ownersInView()));
	const sums = $derived(totals(list));
	const profits = $derived(profitsBy("assetId", sales(), ownersInView()));
	const rows = $derived(
		list.flatMap((holding) => {
			const asset = portfolio.data.assets.find((a) => a.id === holding.assetId);
			return asset ? [{ asset, holding }] : [];
		}),
	);
	const largest = $derived(rows[0]);
	// A week covers a weekend and a holiday; anything older needs an update.
	const recent = $derived(rows.filter((r) => r.asset.priceDate >= isoDaysAgo(7)).length);
	const latest = $derived(
		portfolio.data.transactions
			.filter((tx) => scopeToOwners(tx, ownersInView()))
			.reduce((newest, tx) => (tx.date > newest ? tx.date : newest), ""),
	);
</script>

<div class="overview">
	<section class="abt-card figures">
		<div>
			<span class="label">Current value</span>
			<span class="big abt-num abt-privacy-number">{fmtAmount(sums.value, base)}</span>
		</div>
		<div>
			<span class="label">Paid, costs included</span>
			<span class="big abt-num abt-privacy-number">{fmtAmount(sums.cost, base)}</span>
		</div>
		<div>
			<span class="label">Result</span>
			<span class="big abt-num"
				><Result result={sums.result} cost={sums.cost} currency={base} /></span
			>
		</div>
		{#if profits.size}
			<div>
				<span class="label">Profit on sales</span>
				<span class="big abt-num"
					><Result {...totalProfit(profits.values())} currency={base} /></span
				>
			</div>
		{/if}
	</section>

	<ValueChart />

	<div class="columns">
		<Breakdown {list} />
		<section class="abt-card abt-stack abt-gap-4">
			<h3>At a glance</h3>
			<dl>
				<div>
					<dt>Largest holding</dt>
					<dd>
						{largest
							? `${largest.asset.name}${sums.value > 0 ? `, ${fmtShare(largest.holding.value / sums.value)}` : ""}`
							: "None"}
					</dd>
				</div>
				<div>
					<dt>Assets held</dt>
					<dd>{rows.length}</dd>
				</div>
				<div>
					<dt>Prices from the last 7 days</dt>
					<dd class:stale={recent < rows.length}>{recent} of {rows.length}</dd>
				</div>
				<div>
					<dt>Latest transaction</dt>
					<dd>{latest ? formatDate(latest) : "None"}</dd>
				</div>
			</dl>
		</section>
	</div>

	{#if rows.length}
		<HoldingsTable {rows} {onOpen} />
	{/if}
</div>

<style>
	.overview {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-5);
	}
	.figures {
		display: flex;
		flex-wrap: wrap;
		gap: var(--abt-space-5) 48px;
	}
	.figures > div {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-2);
	}
	.label {
		font-size: var(--abt-text-base);
		color: var(--abt-muted);
	}
	.big {
		font-size: 22px;
		font-weight: 600;
	}
	.columns {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		align-items: start;
		gap: var(--abt-space-5);
	}
	@container (max-width: 820px) {
		.columns {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	h3 {
		margin: 0;
		font-size: var(--abt-text-lg);
		font-weight: 600;
	}
	dl {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-4);
		margin: 0;
		font-size: var(--abt-text-md);
	}
	dl > div {
		display: flex;
		justify-content: space-between;
		gap: var(--abt-space-4);
	}
	dt {
		flex-shrink: 0;
		color: var(--abt-muted);
	}
	dd {
		margin: 0;
		text-align: right;
	}
	.stale {
		color: var(--color-warningText);
	}
</style>
