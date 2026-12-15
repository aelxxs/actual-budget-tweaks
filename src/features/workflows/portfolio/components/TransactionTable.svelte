<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { formatDate } from "@lib/format/date-format.svelte";
	import { Copy, Trash2 } from "@lucide/svelte";
	import { allocationsOf, byDate, netTotal, scopeToOwners } from "../lib/calculations";
	import { fmtPrice, fmtQuantity } from "../lib/format";
	import { baseCurrency, oversold, ownerName, ownersInView, portfolio } from "../lib/store.svelte";
	import type { Transaction } from "../lib/types";
	import Table, { type Column } from "./Table.svelte";

	const {
		transactions,
		showAsset = true,
		onEdit,
		onCopy,
		onDelete,
	}: {
		transactions: Transaction[];
		showAsset?: boolean;
		onEdit: (tx: Transaction) => void;
		onCopy: (tx: Transaction) => void;
		onDelete: (tx: Transaction) => void;
	} = $props();

	type Key = "date" | "asset" | "account" | "side" | "quantity" | "price" | "total";
	const columns = $derived<Column<Key>[]>([
		{ key: "date", label: "Date" },
		...(showAsset ? [{ key: "asset" as const, label: "Asset" }] : []),
		{ key: "account", label: "Account" },
		{ key: "side", label: "Type" },
		{ key: "quantity", label: "Quantity", num: true },
		{ key: "price", label: "Price", num: true },
		{ key: "total", label: "Total with costs", num: true },
	]);
	const base = $derived(baseCurrency());
	const problems = $derived(new Set(oversold()));

	// Amounts follow the owners in view; the buttons act on the whole transaction.
	const rows = $derived(
		[...transactions]
			.sort((a, b) => byDate(b, a))
			.flatMap((tx) => {
				const shown = scopeToOwners(tx, ownersInView());
				return shown ? [{ tx, shown }] : [];
			}),
	);
	const assetName = (id: string) =>
		portfolio.data.assets.find((a) => a.id === id)?.name ?? "Unknown asset";
	const accountName = (id: string) =>
		portfolio.data.accounts.find((a) => a.id === id)?.name ?? "Unknown account";
</script>

{#if rows.length}
	<Table {columns} label="Transactions" actions>
		{#each rows as { tx, shown } (tx.id)}
			<tr>
				<td>
					<button type="button" class="name" title="Edit" onclick={() => onEdit(tx)}
						>{formatDate(tx.date)}</button
					>
				</td>
				{#if showAsset}<td>{assetName(tx.assetId)}</td>{/if}
				<td>
					{accountName(tx.accountId)}
					{#if portfolio.data.owners.length}
						<span class="sub"
							>{allocationsOf(shown)
								.map((a) => ownerName(a.ownerId))
								.join(", ")}</span
						>
					{/if}
				</td>
				<td>
					{tx.side === "buy" ? "Buy" : "Sell"}
					{#if problems.has(tx.id)}<span class="sub bad">Sells more than was held</span>{/if}
				</td>
				<td class="num"><span class="abt-privacy-number">{fmtQuantity(shown.quantity)}</span></td>
				<td class="num">{fmtPrice(tx.unitPrice, tx.currency)}</td>
				<td class="num">
					<span class="abt-privacy-number">{fmtAmount(netTotal(shown), tx.currency)}</span>
					{#if tx.currency !== base}
						<span class="sub"
							><span class="abt-privacy-number">{fmtAmount(netTotal(shown) * tx.rate, base)}</span
							></span
						>
					{/if}
				</td>
				<td class="actions">
					<button
						type="button"
						class="abt-btn abt-btn--sm abt-btn--icon abt-btn--ghost"
						aria-label="Duplicate"
						title="Duplicate"
						onclick={() => onCopy(tx)}><Copy size={14} /></button
					>
					<button
						type="button"
						class="abt-btn abt-btn--sm abt-btn--icon abt-btn--ghost"
						aria-label="Delete"
						title="Delete"
						onclick={() => onDelete(tx)}><Trash2 size={14} /></button
					>
				</td>
			</tr>
		{/each}
	</Table>
{:else}
	<p>No transactions match.</p>
{/if}

<style>
	p {
		margin: 0;
		color: var(--abt-muted);
	}
</style>
