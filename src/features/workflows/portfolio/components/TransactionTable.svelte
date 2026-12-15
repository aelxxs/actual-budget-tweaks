<script lang="ts">
	import { fmtAmount } from "@lib/format/currency";
	import { formatDate } from "@lib/format/date-format.svelte";
	import { Copy, Trash2 } from "@lucide/svelte";
	import { allocationsOf, byDate, netTotal, profitsBy, scopeToOwners } from "../lib/calculations";
	import { fmtPrice, fmtQuantity } from "../lib/format";
	import {
		baseCurrency,
		oversold,
		ownerName,
		ownersInView,
		portfolio,
		sales,
	} from "../lib/store.svelte";
	import type { Transaction } from "../lib/types";
	import Result from "./Result.svelte";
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

	type Key = "date" | "asset" | "account" | "side" | "quantity" | "price" | "total" | "profit";
	const sold = $derived(transactions.some((tx) => tx.side === "sell"));
	const columns = $derived<Column<Key>[]>([
		{ key: "date", label: "Date" },
		...(showAsset ? [{ key: "asset" as const, label: "Asset" }] : []),
		{ key: "account", label: "Account" },
		{ key: "side", label: "Type" },
		{ key: "quantity", label: "Quantity", num: true },
		{ key: "price", label: "Price", num: true },
		{ key: "total", label: "Total with costs", num: true },
		...(sold ? [{ key: "profit" as const, label: "Net profit", num: true }] : []),
	]);
	const base = $derived(baseCurrency());
	const profits = $derived(profitsBy("transactionId", sales(), ownersInView()));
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

	function openRow(e: MouseEvent, tx: Transaction) {
		if (!(e.target as Element).closest(".actions")) {
			onEdit(tx);
		}
	}
</script>

{#if rows.length}
	<Table {columns} label="Transactions" actions>
		{#each rows as { tx, shown } (tx.id)}
			<!-- The date is the button a keyboard reaches; its clicks arrive here like any other. -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
			<tr class="opens" onclick={(e) => openRow(e, tx)}>
				<td>
					<button type="button" class="name" title="Edit">{formatDate(tx.date)}</button>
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
					{#if tx.side === "buy"}Buy{:else}<span class="good">Sell</span>{/if}
					{#if problems.has(tx.id)}<span class="sub problem">Sells more than was held</span>{/if}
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
				{#if sold}
					{@const profit = profits.get(tx.id)}
					<td class="num"
						>{#if profit}<Result {...profit} currency={base} />{/if}</td
					>
				{/if}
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
