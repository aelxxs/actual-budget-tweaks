<script lang="ts">
	import { createLogger } from "@lib/logger";
	import { Pencil, Trash2 } from "@lucide/svelte";
	import { currencyChoices } from "../lib/format";
	import { baseCurrency, ownerName, portfolio, setCurrency } from "../lib/store.svelte";
	import type { Owner, Profile } from "../lib/types";

	const log = createLogger("portfolio");

	const {
		onEdit,
		onDelete,
	}: {
		onEdit: (kind: "owner" | "profile", item?: Owner | Profile) => void;
		onDelete: (kind: "owner" | "profile", item: Owner | Profile) => void;
	} = $props();

	const data = $derived(portfolio.data);
	// Saved exchange rates are into this currency, so it can't change under them.
	const fixed = $derived(data.assets.length > 0 || data.transactions.length > 0);
	const inUse = (id: string) =>
		data.accounts.some((a) => a.ownerId === id) ||
		data.transactions.some((tx) => tx.allocations.some((a) => a.ownerId === id));
	let failed = $state(false);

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
		<ul>
			{#each items as item (item.id)}
				{@const used = kind === "owner" && inUse(item.id)}
				<li>
					<span class="who">
						{item.name}
						{#if "ownerIds" in item}
							<span class="quiet">{item.ownerIds.map(ownerName).join(", ")}</span>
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
				</li>
			{/each}
		</ul>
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
	ul {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		font-size: var(--abt-text-md);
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
