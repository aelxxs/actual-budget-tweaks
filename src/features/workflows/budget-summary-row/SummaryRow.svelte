<script lang="ts">
	import { CELL } from "@lib/actual-dom";
	import { fmtMoney } from "@lib/format/currency";
	import { templatePlanState } from "@features/workflows/template-plan/state.svelte";
	import ActionCard from "./ActionCard.svelte";
	import Breakdown from "./Breakdown.svelte";
	import NativeRoll from "./NativeRoll.svelte";
	import SlotCard from "./SlotCard.svelte";
	import { untrack } from "svelte";
	import { smoothRow } from "./smooth-row";
	import { summaryState } from "./state.svelte";
	import { cachedTotals, loadMonthTotals, prefetchNeighbours, type MonthTotals } from "./totals";

	const { sheet }: { sheet: string } = $props();

	let totals = $derived<MonthTotals | null>(cachedTotals(sheet));

	$effect(() => {
		untrack(() => summaryState.rowsShown++);
		return () => untrack(() => summaryState.rowsShown--);
	});
	let root = $state<HTMLElement | null>(null);

	// Tints Actual's own To Budget card, which sits outside this component.
	$effect(() => {
		const card = root?.closest("[data-abt-summary-row]");
		if (!card || !totals) {
			return;
		}
		card.toggleAttribute("data-abt-to-budget-negative", totals.toBudget < 0);
		card.setAttribute("data-abt-to-budget-known", "");
		// What the figure means, for anyone new to envelope budgeting. On Actual's card itself,
		// since its ::after reads the attribute from there.
		const lead = card.lastElementChild;
		const { toBudget, nextMonth } = totals;
		// A pseudo-element's text can't be blurred, so privacy mode leaves the amount out.
		const note = () =>
			toBudget > 0
				? "Ready to give a job"
				: toBudget < 0
					? "Over-assigned"
					: nextMonth > 0
						? document.body.classList.contains("abt-privacy-enabled")
							? "Some held for next month"
							: `${fmtMoney(nextMonth)} held for next month`
						: "Every dollar has a job";
		const update = () => lead?.setAttribute("data-abt-to-budget-note", note());
		update();
		document.addEventListener("abt:api:privacy", update);
		return () => {
			document.removeEventListener("abt:api:privacy", update);
			card.removeAttribute("data-abt-to-budget-negative");
			card.removeAttribute("data-abt-to-budget-known");
			lead?.removeAttribute("data-abt-to-budget-note");
		};
	});

	const toBudgetCard = $derived(root?.closest("[data-abt-summary-row]")?.lastElementChild ?? null);

	// The To Budget card and ours, eased between widths when content outgrows their floors.
	$effect(() => {
		const card = toBudgetCard as HTMLElement | null;
		const ours = root;
		if (!card || !ours) {
			return;
		}
		return smoothRow(() => [
			card,
			...ours.querySelectorAll<HTMLElement>(":scope > .sr__card, :scope > .ac"),
		]);
	});
	// Re-found whenever Actual re-renders the card (privacy mode rebuilds the amount), so the
	// rolling copy never stays on a detached element.
	let toBudgetAmount = $state<HTMLElement | null>(null);
	$effect(() => {
		const card = toBudgetCard;
		if (!card || !totals) {
			return;
		}
		let current: HTMLElement | null = null;
		const find = () => {
			const el = card.querySelector<HTMLElement>(`${CELL} > span`);
			if (el !== current) {
				toBudgetAmount = current = el;
			}
		};
		find();
		const watch = new MutationObserver(find);
		watch.observe(card, { childList: true, subtree: true });
		return () => watch.disconnect();
	});

	$effect(() => {
		void summaryState.versions[sheet];
		let stale = false;
		loadMonthTotals(sheet)
			.then((t) => {
				if (!stale) {
					totals = t;
				}
				prefetchNeighbours(sheet);
			})
			.catch(() => {});
		return () => {
			stale = true;
		};
	});
</script>

{#if totals}
	{#if toBudgetAmount}
		{#key toBudgetAmount}
			<NativeRoll source={toBudgetAmount} resetKey={sheet} />
		{/key}
	{/if}
	<div class="sr" bind:this={root}>
		{#if !templatePlanState.enabled && toBudgetCard}
			<!-- The breakdown lives in Insights when it's on; the hover only stands in without it. -->
			<Breakdown anchors={[toBudgetCard]} {sheet} {totals} />
		{/if}
		<SlotCard slot={0} {sheet} {totals} />
		<SlotCard slot={1} {sheet} {totals} />
		<ActionCard
			{sheet}
			toBudget={totals.toBudget}
			short={totals.short}
			over={totals.over}
			overspent={totals.overspentNow}
			toApply={totals.toApply}
		/>
	</div>
{:else}
	<!-- Laid out like the real row (the two chosen cards, then the suggestion), so the cards
	     replace it in place. -->
	<div class="sr" aria-hidden="true">
		{#each ["sr__flex", "sr__flex", "is-action"] as kind, i (i)}
			<div class="sr__card abt-card abt-stack is-skeleton {kind}">
				<span class="sr__label">&nbsp;</span>
				<span class="sr__value">&nbsp;</span>
				<span class="sr__sub">&nbsp;</span>
			</div>
		{/each}
	</div>
{/if}

<style>
	/* The cards are items of Actual's month card, which lays out the row; this sizes them. */
	.sr {
		display: contents;
	}

	/*
	 * To Budget and the actions card size to their content; the two chosen cards split the
	 * slack evenly. So a longer suggestion only narrows those two, and nothing moves To Budget.
	 */
	.sr > :global(*) {
		order: 1;
		flex: 0 1 auto;
		min-width: 0;
	}

	/* Narrowest that still fits a label, a short bar, its figure and the line below. */
	.sr > :global(.sr__flex) {
		flex: 1 1 0;
		min-width: 150px;
	}

	/* Floors that cover their usual content, so ordinary changes don't resize them. */
	.sr > :global(.ac) {
		min-width: 210px;
	}

	/* Calm, it's only a menu: the floor of its one short line, leaving the room to the cards. */
	.sr > :global(.ac.is-quiet) {
		min-width: 170px;
	}

	.sr :global(.sr__card) {
		--abt-pad: var(--abt-space-3) var(--abt-space-5);
		justify-content: center;
	}

	/* Fixed line heights keep every card, placeholders included, at the row's shared height. */
	.sr :global(.sr__label) {
		overflow: hidden;
		line-height: 14px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.sr :global(.sr__value) {
		line-height: 22px;
		font-size: var(--abt-text-xl);
		font-weight: 600;
		color: var(--color-pageText);
	}

	.sr > .sr__card.is-action {
		min-width: 210px;
	}

	.sr__card.is-skeleton > span {
		width: 60%;
		border-radius: var(--abt-radius-sm);
		background: var(--abt-panel-track);
	}

	.sr__card.is-skeleton > span + span {
		width: 80%;
	}
</style>
