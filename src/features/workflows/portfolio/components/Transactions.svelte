<script lang="ts">
	import { portfolio } from "../lib/store.svelte";
	import type { Transaction } from "../lib/types";
	import TransactionTable from "./TransactionTable.svelte";

	const rowActions: {
		onEdit: (tx: Transaction) => void;
		onCopy: (tx: Transaction) => void;
		onDelete: (tx: Transaction) => void;
	} = $props();

	const CLEARED = { asset: "", account: "", side: "", from: "", to: "" };
	let filters = $state({ ...CLEARED });
	const filtered = $derived(Object.values(filters).some(Boolean));
	const shown = $derived(
		portfolio.data.transactions.filter(
			(tx) =>
				(!filters.asset || tx.assetId === filters.asset) &&
				(!filters.account || tx.accountId === filters.account) &&
				(!filters.side || tx.side === filters.side) &&
				(!filters.from || tx.date >= filters.from) &&
				(!filters.to || tx.date <= filters.to),
		),
	);
</script>

<div class="abt-stack abt-gap-4">
	<div class="abt-cluster">
		<select class="abt-input" aria-label="Asset" bind:value={filters.asset}>
			<option value="">All assets</option>
			{#each portfolio.data.assets as asset (asset.id)}
				<option value={asset.id}>{asset.name}</option>
			{/each}
		</select>
		<select class="abt-input" aria-label="Account" bind:value={filters.account}>
			<option value="">All accounts</option>
			{#each portfolio.data.accounts as account (account.id)}
				<option value={account.id}>{account.name}</option>
			{/each}
		</select>
		<select class="abt-input" aria-label="Type" bind:value={filters.side}>
			<option value="">Buys and sells</option>
			<option value="buy">Buys</option>
			<option value="sell">Sells</option>
		</select>
		<input class="abt-input" type="date" aria-label="From" bind:value={filters.from} />
		<input class="abt-input" type="date" aria-label="To" bind:value={filters.to} />
		{#if filtered}
			<button
				type="button"
				class="abt-btn abt-btn--ghost"
				onclick={() => (filters = { ...CLEARED })}
			>
				Clear filters
			</button>
		{/if}
	</div>
	<TransactionTable transactions={shown} {...rowActions} />
</div>

<style>
	select {
		max-width: 220px;
	}
</style>
