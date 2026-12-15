<script lang="ts">
	import { downloadText } from "@lib/dom/download";
	import { decimalMark } from "@lib/format/currency";
	import { isoDate } from "@lib/format/months";
	import { createLogger } from "@lib/logger";
	import { Pencil, Trash2 } from "@lucide/svelte";
	import {
		assetsCsv,
		parseFile,
		planImport,
		transactionsCsv,
		type ImportPlan,
		type ParsedFile,
	} from "../lib/csv";
	import { currencyChoices } from "../lib/format";
	import { baseCurrency, newId, portfolio, setCurrency } from "../lib/store.svelte";
	import type { Owner, Profile } from "../lib/types";
	import OrderedList from "./OrderedList.svelte";

	const log = createLogger("portfolio");

	const {
		onEdit,
		onDelete,
		onImport,
	}: {
		onEdit: (kind: "owner" | "profile", item?: Owner | Profile) => void;
		onDelete: (kind: "owner" | "profile", item: Owner | Profile) => void;
		onImport: (plan: ImportPlan) => void;
	} = $props();

	const data = $derived(portfolio.data);
	// Saved exchange rates are into this currency, so it can't change under them.
	const fixed = $derived(data.assets.length > 0 || data.transactions.length > 0);
	const inUse = (id: string) =>
		data.accounts.some((a) => a.ownerId === id) ||
		data.transactions.some((tx) => tx.allocations.some((a) => a.ownerId === id));
	let failed = $state(false);

	const ownersOf = ({ ownerIds }: Profile) =>
		data.owners
			.filter((owner) => ownerIds.includes(owner.id))
			.map((owner) => owner.name)
			.join(", ");

	function exportCsv(name: string, write: typeof assetsCsv) {
		const text = write($state.snapshot(data), baseCurrency(), decimalMark());
		downloadText(`portfolio-${name}-${isoDate()}.csv`, text, "text/csv;charset=utf-8");
	}

	let picker: HTMLInputElement;
	let unreadable = $state("");
	async function readFiles() {
		const files = [...(picker.files ?? [])];
		unreadable = "";
		const parsed: ParsedFile[] = [];
		for (const file of files) {
			const found = await file.text().then(
				(text) => parseFile(file.name, text),
				() => null,
			);
			if (!found) {
				unreadable = file.name;
				break;
			}
			parsed.push(found);
		}
		// Emptied, so choosing the corrected file again counts as a change.
		picker.value = "";
		if (unreadable || !parsed.length) {
			return;
		}
		onImport(
			planImport(parsed, $state.snapshot(data), {
				base: baseCurrency(),
				newId,
				now: Date.now(),
				actualAccounts: $state.snapshot(portfolio.actualAccounts),
			}),
		);
	}

	async function pickCurrency(code: string) {
		failed = false;
		try {
			await setCurrency(code);
		} catch (err) {
			log.error("failed to save the currency", err);
			failed = true;
		}
	}
</script>

{#snippet list(kind: "owner" | "profile", items: (Owner | Profile)[], empty: string)}
	{#if items.length}
		<OrderedList {kind} {items}>
			{#snippet row(item: Owner | Profile)}
				{@const used = kind === "owner" && inUse(item.id)}
				<span class="who">
					{item.name}
					{#if "ownerIds" in item}
						<span class="quiet">{ownersOf(item)}</span>
					{/if}
				</span>
				<button
					type="button"
					class="abt-btn abt-btn--sm abt-btn--icon abt-btn--ghost"
					aria-label="Edit {item.name}"
					onclick={() => onEdit(kind, item)}><Pencil size={14} /></button
				>
				<button
					type="button"
					class="abt-btn abt-btn--sm abt-btn--icon abt-btn--ghost"
					aria-label="Delete {item.name}"
					disabled={used}
					title={used ? "Still has accounts or transactions" : undefined}
					onclick={() => onDelete(kind, item)}><Trash2 size={14} /></button
				>
			{/snippet}
		</OrderedList>
	{:else}
		<p>{empty}</p>
	{/if}
{/snippet}

<div class="setup">
	<section class="abt-card abt-stack abt-gap-4">
		<div class="abt-repel">
			<h3>Owners</h3>
			<button type="button" class="abt-btn abt-btn--sm" onclick={() => onEdit("owner")}
				>Add owner</button
			>
		</div>
		{@render list(
			"owner",
			data.owners,
			"Add the people in your household to record who owns what. Without owners, everything counts as one portfolio.",
		)}
	</section>
	<section class="abt-card abt-stack abt-gap-4">
		<div class="abt-repel">
			<h3>Profiles</h3>
			<button
				type="button"
				class="abt-btn abt-btn--sm"
				disabled={!data.owners.length}
				onclick={() => onEdit("profile")}>Add profile</button
			>
		</div>
		{@render list(
			"profile",
			data.profiles,
			"A profile is a group of owners, such as Parents, to view the portfolio by.",
		)}
	</section>
	<section class="abt-card abt-stack abt-gap-4">
		<div class="abt-repel">
			<h3>Portfolio currency</h3>
			<select
				class="abt-input"
				aria-label="Portfolio currency"
				value={baseCurrency()}
				disabled={fixed}
				onchange={(e) => void pickCurrency(e.currentTarget.value)}
			>
				{#each currencyChoices(baseCurrency()) as code (code)}
					<option value={code}>{code}</option>
				{/each}
			</select>
		</div>
		<p>
			{fixed
				? "Every total is in this currency. It can't change once you have assets, because their exchange rates are saved in it."
				: "Every total is shown in this currency. Choose it before adding your first asset."}
		</p>
		{#if failed}
			<p class="problem" role="alert">Couldn't save the currency. Try again.</p>
		{/if}
	</section>
	<section class="abt-card abt-stack abt-gap-4">
		<h3>Export and import</h3>
		<p>
			CSV files with everyone's assets and transactions, to keep as a copy or edit in a spreadsheet.
			Importing adds new rows and updates the ones whose ID is already here. You see what changes
			before anything is saved.
		</p>
		<div class="abt-cluster">
			<button
				type="button"
				class="abt-btn abt-btn--sm"
				disabled={!data.assets.length}
				onclick={() => exportCsv("assets", assetsCsv)}>Export assets</button
			>
			<button
				type="button"
				class="abt-btn abt-btn--sm"
				disabled={!data.transactions.length}
				onclick={() => exportCsv("transactions", transactionsCsv)}>Export transactions</button
			>
			<button type="button" class="abt-btn abt-btn--sm" onclick={() => picker.click()}
				>Import…</button
			>
			<input
				bind:this={picker}
				type="file"
				accept=".csv,text/csv"
				multiple
				hidden
				aria-label="CSV files to import"
				onchange={() => void readFiles()}
			/>
		</div>
		{#if unreadable}
			<p class="problem" role="alert">
				{unreadable} doesn't look like portfolio assets or transactions. Export a file to see the columns
				it needs.
			</p>
		{/if}
	</section>
</div>

<style>
	.setup {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		align-items: start;
		gap: var(--abt-space-5);
	}
	h3 {
		margin: 0;
		font-size: var(--abt-text-lg);
		font-weight: 600;
	}
	p {
		margin: 0;
		font-size: var(--abt-text-base);
		line-height: 1.5;
		color: var(--abt-muted);
	}
	.problem {
		color: var(--color-errorText);
	}
	.who {
		flex: 1;
	}
	.quiet {
		display: block;
		font-size: var(--abt-text-sm);
		color: var(--abt-muted);
	}
</style>
