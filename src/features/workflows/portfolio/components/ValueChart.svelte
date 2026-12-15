<script lang="ts">
	import { isoDate } from "@lib/format/months";
	import { createLogger } from "@lib/logger";
	import { datesBetween, scopeToOwners, valueHistory } from "../lib/calculations";
	import { dailyHistory } from "../lib/market";
	import { baseCurrency, ownersInView, portfolio } from "../lib/store.svelte";
	import type { PricePoint } from "../lib/types";
	import LineChart from "./LineChart.svelte";

	/** What the holdings in view were worth since their first purchase. */

	const log = createLogger("portfolio");

	const base = $derived(baseCurrency());
	const data = $derived(portfolio.data);
	const traded = $derived(
		data.assets.filter((asset) => data.transactions.some((tx) => tx.assetId === asset.id)),
	);
	// From everyone's first transaction, so switching between owners needs no new prices.
	const start = $derived(
		data.transactions.reduce((first, tx) => (tx.date < first ? tx.date : first), isoDate()),
	);

	let prices = $state.raw(new Map<string, PricePoint[]>());
	let rates = $state.raw(new Map<string, PricePoint[]>());
	let missing = $state.raw<string[]>([]);
	let loading = $state(true);

	interface Wanted {
		start: string;
		base: string;
		assets: { id: string; name: string; symbol: string; currency: string }[];
	}
	// As text, so a reload that changes none of it doesn't start over.
	const wanted = $derived(
		JSON.stringify({
			start,
			base,
			assets: traded.map(({ id, name, symbol, currency }) => ({ id, name, symbol, currency })),
		} satisfies Wanted),
	);

	async function fetchHistory({ start, base, assets }: Wanted) {
		const prices = new Map<string, PricePoint[]>();
		const rates = new Map<string, PricePoint[]>();
		const missing: string[] = [];
		const currencies = new Set(assets.map((a) => a.currency).filter((code) => code !== base));
		await Promise.all([
			...assets.map(async ({ id, name, symbol, currency }) => {
				try {
					const found = symbol ? await dailyHistory(symbol, start) : null;
					if (found?.points.length && found.currency === currency) {
						prices.set(id, found.points);
						return;
					}
				} catch (err) {
					log.warn("price history failed", err);
				}
				missing.push(name);
			}),
			...[...currencies].map(async (code) => {
				try {
					rates.set(code, (await dailyHistory(`${code}${base}=X`, start)).points);
				} catch (err) {
					log.warn("exchange rate history failed", err);
				}
			}),
		]);
		return { prices, rates, missing: missing.sort() };
	}

	$effect(() => {
		const request: Wanted = JSON.parse(wanted);
		let current = true;
		loading = true;
		void fetchHistory(request).then((found) => {
			if (current) {
				({ prices, rates, missing } = found);
				loading = false;
			}
		});
		return () => {
			current = false;
		};
	});

	const shown = $derived(
		data.transactions.flatMap((tx) => scopeToOwners(tx, ownersInView()) ?? []),
	);
	const points = $derived.by(() => {
		const today = isoDate();
		const first = shown.reduce((date, tx) => (tx.date < date ? tx.date : date), today);
		return valueHistory(shown, data.assets, datesBetween(first, today), prices, rates, base);
	});
	const estimated = $derived(
		missing.filter((name) =>
			shown.some((tx) => data.assets.find((a) => a.id === tx.assetId)?.name === name),
		),
	);
</script>

<section class="abt-card abt-stack abt-gap-4">
	<h3>Value over time</h3>
	{#if loading}
		<span
			class="abt-skeleton"
			style:height="calc(var(--pf-plot-height) + 40px)"
			aria-label="Loading value over time"
		></span>
	{:else if points.length > 1}
		<LineChart {points} currency={base} label="Value over time" amounts />
		{#if estimated.length}
			<p>
				No price history for {estimated.join(", ")}, so the prices in your records are used instead.
			</p>
		{/if}
	{:else}
		<p>The chart starts the day after the first purchase.</p>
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
		font-size: var(--abt-text-sm);
		color: var(--abt-muted);
	}
</style>
