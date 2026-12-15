<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { formatDate } from "@lib/format/date-format.svelte";
	import { createLogger } from "@lib/logger";
	import { ArrowLeft } from "@lucide/svelte";
	import { holdings, profitsBy, replay, yearlyGrowth } from "../lib/calculations";
	import { TYPE_LABELS, fmtPrice, fmtQuantity, fmtSignedShare } from "../lib/format";
	import { priceHistory, type Series } from "../lib/market";
	import {
		baseCurrency,
		ownerName,
		ownersInView,
		portfolio,
		positions,
		sales,
		save,
	} from "../lib/store.svelte";
	import type { Asset, Transaction } from "../lib/types";
	import LineChart from "./LineChart.svelte";
	import Result from "./Result.svelte";
	import TransactionTable from "./TransactionTable.svelte";

	const log = createLogger("portfolio");

	const {
		asset,
		onBack,
		onEditAsset,
		onDeleteAsset,
		...rowActions
	}: {
		asset: Asset;
		onBack: () => void;
		onEditAsset: () => void;
		onDeleteAsset: () => void;
		onEdit: (tx: Transaction) => void;
		onCopy: (tx: Transaction) => void;
		onDelete: (tx: Transaction) => void;
	} = $props();

	const base = $derived(baseCurrency());
	const transactions = $derived(
		portfolio.data.transactions.filter((tx) => tx.assetId === asset.id),
	);
	const holding = $derived(holdings(positions(), [asset], ownersInView())[0]);
	const profit = $derived(profitsBy("assetId", sales(), ownersInView()).get(asset.id));
	const byOwner = $derived.by(() => {
		const units = new Map<string, number>();
		for (const p of holding?.positions ?? []) {
			units.set(p.ownerId, (units.get(p.ownerId) ?? 0) + p.quantity);
		}
		return [...units];
	});
	// Archiving hides an asset from lists, so one still held by anyone has to stay.
	const held = $derived(replay(transactions).positions.length > 0);

	const symbol = $derived(asset.symbol);
	let history = $state<Series | null>(null);
	let historyStatus = $state<"loading" | "ready" | "none">("loading");
	$effect(() => {
		history = null;
		historyStatus = symbol ? "loading" : "none";
		if (!symbol) {
			return;
		}
		let current = true;
		priceHistory(symbol)
			.then((found) => {
				if (current) {
					history = found;
					historyStatus = found.points.length > 1 ? "ready" : "none";
				}
			})
			.catch((err) => {
				log.warn("price history failed", err);
				if (current) {
					historyStatus = "none";
				}
			});
		return () => {
			current = false;
		};
	});
	const growth = $derived(history ? yearlyGrowth(history.points) : null);
	let failed = $state(false);

	async function toggleArchived() {
		failed = false;
		try {
			await save("asset", { ...$state.snapshot(asset), archived: !asset.archived });
		} catch (err) {
			log.error("failed to archive", err);
			failed = true;
		}
	}
</script>

<div class="detail">
	<div class="abt-repel head">
		<div class="title">
			<button
				type="button"
				class="abt-btn abt-btn--icon abt-btn--ghost"
				aria-label="Back"
				onclick={onBack}><ArrowLeft size={16} /></button
			>
			<div>
				<h3>{asset.name}</h3>
				<span class="quiet">
					{[TYPE_LABELS[asset.type], asset.symbol, asset.isin, asset.exchange]
						.filter(Boolean)
						.join(" · ")}
				</span>
			</div>
		</div>
		<div class="abt-cluster">
			<button type="button" class="abt-btn abt-btn--sm" onclick={onEditAsset}>Edit</button>
			<button
				type="button"
				class="abt-btn abt-btn--sm"
				disabled={held && !asset.archived}
				title={held && !asset.archived ? "Still held, so it can't be archived" : undefined}
				onclick={toggleArchived}>{asset.archived ? "Restore" : "Archive"}</button
			>
			<button type="button" class="abt-btn abt-btn--sm abt-tone-danger" onclick={onDeleteAsset}
				>Delete</button
			>
		</div>
	</div>
	{#if failed}
		<p class="problem" role="alert">Couldn't save this to the budget. Try again.</p>
	{/if}

	<section class="abt-card figures">
		<div>
			<span class="quiet">Value</span>
			<span class="big abt-num abt-privacy-number">{fmtAmount(holding?.value ?? 0, base)}</span>
			{#if asset.currency !== base}
				<span class="quiet abt-num abt-privacy-number"
					>{fmtAmount((holding?.quantity ?? 0) * asset.price, asset.currency)}</span
				>
			{/if}
		</div>
		<div>
			<span class="quiet">Result</span>
			<span class="big abt-num">
				<Result
					result={(holding?.value ?? 0) - (holding?.cost ?? 0)}
					cost={holding?.cost ?? 0}
					currency={base}
				/>
			</span>
		</div>
		{#if profit}
			<div>
				<span class="quiet">Profit on sales</span>
				<span class="big abt-num"><Result {...profit} currency={base} /></span>
			</div>
		{/if}
		<div>
			<span class="quiet">Quantity</span>
			<span class="big abt-num abt-privacy-number">{fmtQuantity(holding?.quantity ?? 0)}</span>
			{#if portfolio.data.owners.length}
				{#each byOwner as [id, units] (id)}
					<span class="quiet abt-num"
						>{ownerName(id)}: <span class="abt-privacy-number">{fmtQuantity(units)}</span></span
					>
				{/each}
			{/if}
		</div>
		<div>
			<span class="quiet">Price</span>
			<span class="big abt-num">{fmtPrice(asset.price, asset.currency)}</span>
			{#if asset.priceDate}<span class="quiet">{formatDate(asset.priceDate)}</span>{/if}
		</div>
		{#if asset.currency !== base}
			<div>
				<span class="quiet">{base} per {asset.currency}</span>
				<span class="big abt-num">{fmtQuantity(asset.rate)}</span>
				{#if asset.rateDate}<span class="quiet">{formatDate(asset.rateDate)}</span>{/if}
			</div>
		{/if}
		{#if growth !== null}
			<div>
				<span class="quiet">Average price growth per year</span>
				<span class="big abt-num">{fmtSignedShare(growth)}</span>
				<span class="quiet">Without dividends</span>
			</div>
		{/if}
	</section>

	<section class="abt-card">
		{#if historyStatus === "loading"}
			<span class="abt-skeleton" style:height="240px" aria-label="Loading price history"></span>
		{:else if history && historyStatus === "ready"}
			<LineChart
				points={history.points}
				currency={history.currency}
				label="Price over the past years, with purchases and sales marked"
				{transactions}
			/>
		{:else}
			<p>
				{symbol
					? "No price history found for this symbol."
					: "Add a Yahoo Finance symbol to see the price history."}
			</p>
		{/if}
	</section>

	<TransactionTable {transactions} showAsset={false} {...rowActions} />
</div>

<style>
	.detail {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-5);
	}
	.head {
		flex-wrap: wrap;
	}
	.title {
		display: flex;
		align-items: center;
		gap: var(--abt-space-3);
		min-width: 0;
	}
	h3 {
		margin: 0;
		font-size: var(--abt-text-xl);
		font-weight: 600;
	}
	p {
		margin: 0;
		color: var(--abt-muted);
	}
	.problem {
		color: var(--color-errorText);
	}
	.quiet {
		font-size: var(--abt-text-base);
		color: var(--abt-muted);
	}
	.figures {
		display: flex;
		flex-wrap: wrap;
		gap: var(--abt-space-5) 40px;
	}
	.figures > div {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--abt-space-1);
	}
	.big {
		font-size: 18px;
		font-weight: 600;
	}
</style>
