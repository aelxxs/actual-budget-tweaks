<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { formatDate } from "@lib/format/date-format.svelte";
	import { fmtPrice } from "../lib/format";
	import type { PricePoint, Transaction } from "../lib/types";

	/** A price or a value over time, marked where `transactions` bought and sold. */
	const {
		points,
		currency,
		label,
		transactions = [],
		amounts = false,
	}: {
		points: PricePoint[];
		currency: string;
		label: string;
		transactions?: Transaction[];
		/** The points are what someone holds, not market prices, so privacy mode hides them. */
		amounts?: boolean;
	} = $props();
	const fmt = $derived(amounts ? fmtAmount : fmtPrice);

	const time = (date: string) => Date.parse(date);
	const start = $derived(time(points[0].date));
	const end = $derived(time(points[points.length - 1].date));
	const marks = $derived(
		transactions
			.filter((tx) => tx.currency === currency && time(tx.date) >= start && time(tx.date) <= end)
			.map((tx) => ({ ...tx, at: time(tx.date) })),
	);
	const prices = $derived([...points.map((p) => p.price), ...marks.map((m) => m.unitPrice)]);
	// Room above and below, so the line and its marks don't touch the edges.
	const range = $derived.by(() => {
		const low = Math.min(...prices);
		const high = Math.max(...prices);
		const pad = (high - low || high || 1) * 0.08;
		return { low: Math.max(0, low - pad), high: high + pad };
	});
	const x = (at: number) => ((at - start) / (end - start || 1)) * 100;
	const y = (price: number) => (1 - (price - range.low) / (range.high - range.low)) * 100;
	const line = $derived(
		points
			.map((p, i) => `${i ? "L" : "M"}${x(time(p.date)).toFixed(2)},${y(p.price).toFixed(2)}`)
			.join(""),
	);

	let hovered = $state<number | null>(null);
	const at = $derived(hovered === null ? null : (points[hovered] ?? null));

	function point(e: PointerEvent) {
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const target = start + ((e.clientX - box.left) / box.width) * (end - start);
		hovered = points.reduce(
			(best, p, i) =>
				Math.abs(time(p.date) - target) < Math.abs(time(points[best].date) - target) ? i : best,
			0,
		);
	}
</script>

<figure aria-label={label}>
	<figcaption>
		<span class="now abt-num">
			{#if at}
				{formatDate(at.date)} ·
				<span class:abt-privacy-number={amounts}>{fmt(at.price, currency)}</span>
			{:else}
				<span class:abt-privacy-number={amounts}
					>{fmt(points[points.length - 1].price, currency)}</span
				>
			{/if}
		</span>
		{#if marks.length}
			<span class="key"><span class="mark" aria-hidden="true"></span>Bought</span>
			<span class="key"><span class="mark is-sell" aria-hidden="true"></span>Sold</span>
		{/if}
	</figcaption>
	<div
		class="plot"
		role="presentation"
		onpointermove={point}
		onpointerleave={() => (hovered = null)}
	>
		<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
			<path class="area" d="{line}L100,100L0,100Z" />
			<path class="line" d={line} />
		</svg>
		<span class="scale is-top abt-num" class:abt-privacy-number={amounts}
			>{fmtAmount(range.high, currency)}</span
		>
		<span class="scale is-bottom abt-num" class:abt-privacy-number={amounts}
			>{fmtAmount(range.low, currency)}</span
		>
		{#each marks as mark (mark.id)}
			<span
				class="mark is-placed"
				class:is-sell={mark.side === "sell"}
				style:left="{x(mark.at)}%"
				style:top="{y(mark.unitPrice)}%"
				title="{mark.side === 'buy' ? 'Bought' : 'Sold'} {formatDate(mark.date)} at {fmtPrice(
					mark.unitPrice,
					currency,
				)}"
			></span>
		{/each}
		{#if at}
			<span class="cross" style:left="{x(time(at.date))}%"></span>
		{/if}
	</div>
	<div class="axis abt-num">
		<span>{formatDate(points[0].date)}</span>
		<span>{formatDate(points[points.length - 1].date)}</span>
	</div>
</figure>

<style>
	figure {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-3);
		margin: 0;
		font-size: var(--abt-text-sm);
		color: var(--abt-muted);
	}
	figcaption {
		display: flex;
		align-items: center;
		gap: var(--abt-space-5);
	}
	.now {
		flex: 1;
		color: var(--abt-ink);
		font-size: var(--abt-text-md);
		font-weight: 600;
	}
	.key {
		display: inline-flex;
		align-items: center;
		gap: var(--abt-space-2);
	}
	.plot {
		position: relative;
		height: var(--pf-plot-height);
		border-bottom: 1px solid var(--abt-line);
		touch-action: none;
	}
	svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	.line {
		fill: none;
		stroke: var(--abt-data);
		stroke-width: 2;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
	}
	.area {
		fill: var(--abt-data-1);
	}
	.scale {
		position: absolute;
		left: 0;
		font-size: var(--abt-text-xs);
		pointer-events: none;
	}
	.is-top {
		top: 0;
	}
	.is-bottom {
		bottom: var(--abt-space-1);
	}
	/* Filled for a purchase, hollow for a sale, so they differ without relying on colour. */
	.mark {
		box-sizing: border-box;
		display: inline-block;
		width: 10px;
		height: 10px;
		border: 2px solid var(--abt-ink);
		border-radius: var(--abt-radius-pill);
		background: var(--abt-ink);
	}
	.mark.is-sell {
		background: var(--abt-panel-surface);
	}
	.mark.is-placed {
		position: absolute;
		translate: -50% -50%;
	}
	.cross {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 1px;
		background: var(--abt-ink-4);
		pointer-events: none;
	}
	.axis {
		display: flex;
		justify-content: space-between;
	}
</style>
