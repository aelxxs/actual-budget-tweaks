<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { resultShare } from "../lib/calculations";
	import { fmtSignedShare } from "../lib/format";

	/** A gain or loss, with its share of what was paid if that's given. */
	const {
		result,
		cost = 0,
		currency,
	}: { result: number; cost?: number; currency: string } = $props();
	const share = $derived(resultShare(result, cost));
	// Under half a cent either way is neither a gain nor a loss.
	const tone = $derived(Math.abs(result) < 0.005 ? "" : result > 0 ? "good" : "bad");
</script>

<span class={tone}>
	<span class="abt-privacy-number">{fmtAmount(result, currency, { sign: true })}</span>
	{#if share !== null}
		<span class="share">{fmtSignedShare(share)}</span>
	{/if}
</span>

<style>
	.good {
		color: var(--color-budgetNumberPositive);
	}
	.bad {
		color: var(--color-budgetNumberNegative);
	}
	.share {
		display: block;
		font-size: var(--abt-text-sm);
	}
</style>
