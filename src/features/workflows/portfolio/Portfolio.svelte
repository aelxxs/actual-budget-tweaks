<script lang="ts">
	import { loadDatePrefs } from "@lib/format/date-format.svelte";
	import { createLogger } from "@lib/logger";
	import { Plus, RefreshCw } from "@lucide/svelte";
	import { onMount } from "svelte";
	import AccountDialog from "./components/AccountDialog.svelte";
	import Accounts from "./components/Accounts.svelte";
	import AssetDetail from "./components/AssetDetail.svelte";
	import AssetDialog from "./components/AssetDialog.svelte";
	import Assets from "./components/Assets.svelte";
	import ConfirmDialog from "./components/ConfirmDialog.svelte";
	import ImportDialog from "./components/ImportDialog.svelte";
	import NameDialog from "./components/NameDialog.svelte";
	import Overview from "./components/Overview.svelte";
	import Setup from "./components/Setup.svelte";
	import TransactionDialog from "./components/TransactionDialog.svelte";
	import Transactions from "./components/Transactions.svelte";
	import { breaksSales } from "./lib/calculations";
	import type { ImportPlan } from "./lib/csv";
	import {
		load,
		oversold,
		portfolio,
		remove,
		removeAsset,
		reset,
		updatePrices,
		type Tab,
	} from "./lib/store.svelte";
	import type { Asset, Owner, PortfolioAccount, Profile, Transaction } from "./lib/types";

	const log = createLogger("portfolio");

	const TABS: { value: Tab; label: string }[] = [
		{ value: "overview", label: "Overview" },
		{ value: "assets", label: "Assets" },
		{ value: "accounts", label: "Accounts" },
		{ value: "transactions", label: "Transactions" },
		{ value: "setup", label: "Owners & setup" },
	];
	const tab = $derived(portfolio.tab);

	type Dialog =
		| { kind: "asset"; asset?: Asset }
		| { kind: "account"; account?: PortfolioAccount }
		| { kind: "tx"; transaction?: Transaction; copy?: boolean; assetId?: string }
		| { kind: "name"; of: "owner" | "profile"; item?: Owner | Profile }
		| { kind: "import"; plan: ImportPlan }
		| { kind: "confirm"; title: string; message: string; run: () => Promise<void> };
	let dialog = $state.raw<Dialog | null>(null);
	const close = () => (dialog = null);

	const data = $derived(portfolio.data);
	const asset = $derived(data.assets.find((a) => a.id === portfolio.assetId));
	const canRecord = $derived(
		data.accounts.some((a) => !a.archived) && data.assets.some((a) => !a.archived),
	);

	onMount(() => {
		reset();
		void loadDatePrefs();
		void load();
		// Actual has no event for another device's changes, or for Ctrl+Z reverting ours.
		const onFocus = () => void load();
		const onKey = (e: KeyboardEvent) => {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
				setTimeout(() => void load(), 300);
			}
		};
		window.addEventListener("focus", onFocus);
		document.addEventListener("keydown", onKey, true);
		return () => {
			window.removeEventListener("focus", onFocus);
			document.removeEventListener("keydown", onKey, true);
		};
	});

	let updating = $state(false);
	let priceNotice = $state("");
	async function refreshPrices() {
		updating = true;
		priceNotice = "";
		try {
			const { updated, failed, manual } = await updatePrices();
			priceNotice = [
				`${updated} ${updated === 1 ? "price" : "prices"} updated.`,
				failed.length ? `No price found for ${failed.join(", ")}; the last one is kept.` : "",
				manual ? `${manual} without a symbol, so unchanged.` : "",
			]
				.filter(Boolean)
				.join(" ");
		} catch (err) {
			log.error("failed to save prices", err);
			priceNotice = "Couldn't save the new prices to the budget. Try again.";
		} finally {
			updating = false;
		}
	}

	function show(next: Tab) {
		portfolio.tab = next;
		portfolio.assetId = null;
	}

	const rowActions = {
		onEdit: (transaction: Transaction) => (dialog = { kind: "tx", transaction }),
		onCopy: (transaction: Transaction) => (dialog = { kind: "tx", transaction, copy: true }),
		onDelete: (transaction: Transaction) => {
			const rest = data.transactions.filter((tx) => tx.id !== transaction.id);
			dialog = {
				kind: "confirm",
				title: "Delete this transaction?",
				message: breaksSales(data.transactions, rest)
					? "A later sale depends on this purchase. Without it, that sale sells more than was held, and your totals will be off until you correct it."
					: "Your holdings and totals are worked out again without it.",
				run: () => remove("tx", transaction.id),
			};
		},
	};

	function confirmDeleteAsset(target: Asset) {
		const count = data.transactions.filter((tx) => tx.assetId === target.id).length;
		dialog = {
			kind: "confirm",
			title: `Delete ${target.name}?`,
			message: count
				? `This also deletes its ${count === 1 ? "transaction" : `${count} transactions`}. To keep the history of something you no longer hold, archive it instead.`
				: "It has no transactions.",
			run: async () => {
				await removeAsset(target.id);
				portfolio.assetId = null;
			},
		};
	}
</script>

<div class="pf">
	<header class="abt-controls-quiet">
		<h2>Portfolio</h2>
		<div class="abt-seg" role="group" aria-label="Portfolio pages">
			{#each TABS as item (item.value)}
				<button type="button" aria-pressed={tab === item.value} onclick={() => show(item.value)}
					>{item.label}</button
				>
			{/each}
		</div>
		<div class="actions">
			{#if data.owners.length}
				<select class="abt-input" aria-label="Owners shown" bind:value={portfolio.view}>
					<option value="all">Everyone</option>
					{#if data.profiles.length}
						<optgroup label="Profiles">
							{#each data.profiles as profile (profile.id)}
								<option value="profile:{profile.id}">{profile.name}</option>
							{/each}
						</optgroup>
					{/if}
					<optgroup label="Owners">
						{#each data.owners as owner (owner.id)}
							<option value="owner:{owner.id}">{owner.name}</option>
						{/each}
					</optgroup>
				</select>
			{/if}
			{#if data.assets.length}
				<button type="button" class="abt-btn" disabled={updating} onclick={refreshPrices}>
					<RefreshCw size={14} />{updating ? "Updating…" : "Update prices"}
				</button>
			{/if}
			{#if tab === "accounts"}
				<button
					type="button"
					class="abt-btn abt-tone-accent"
					disabled={portfolio.status !== "ready"}
					onclick={() => (dialog = { kind: "account" })}><Plus size={14} />Add account</button
				>
			{:else if tab === "assets" && !asset}
				<button
					type="button"
					class="abt-btn abt-tone-accent"
					disabled={portfolio.status !== "ready"}
					onclick={() => (dialog = { kind: "asset" })}><Plus size={14} />Add asset</button
				>
			{:else if canRecord}
				<button
					type="button"
					class="abt-btn abt-tone-accent"
					onclick={() =>
						(dialog = { kind: "tx", assetId: asset && !asset.archived ? asset.id : undefined })}
					><Plus size={14} />Add transaction</button
				>
			{/if}
		</div>
	</header>

	<div class="body">
		<div class="content">
			{#if priceNotice}
				<p role="status">{priceNotice}</p>
			{/if}
			{#if oversold().length}
				<p class="problem" role="alert">
					{oversold().length === 1 ? "One sale sells" : `${oversold().length} sales sell`} more than was
					held, so totals may be off. Look for the mark under Transactions.
				</p>
			{/if}

			{#if portfolio.status === "loading"}
				<span class="abt-skeleton" style:height="84px" aria-label="Loading portfolio"></span>
				<span class="abt-skeleton" style:height="240px"></span>
			{:else if portfolio.status === "failed"}
				<p class="problem" role="alert">Couldn't read the portfolio from this budget.</p>
				<div>
					<button type="button" class="abt-btn" onclick={() => void load()}>Try again</button>
				</div>
			{:else if tab === "setup"}
				<Setup
					onEdit={(of, item) => (dialog = { kind: "name", of, item })}
					onImport={(plan) => (dialog = { kind: "import", plan })}
					onDelete={(of, item) =>
						(dialog = {
							kind: "confirm",
							title: `Delete ${item.name}?`,
							message:
								of === "owner"
									? "They have no accounts or transactions, and leave any profile they're in."
									: "Its owners and their investments stay.",
							run: () => remove(of, item.id),
						})}
				/>
			{:else if asset}
				<AssetDetail
					{asset}
					onBack={() => (portfolio.assetId = null)}
					onEditAsset={() => (dialog = { kind: "asset", asset })}
					onDeleteAsset={() => confirmDeleteAsset(asset)}
					{...rowActions}
				/>
			{:else if tab === "accounts" && data.accounts.length}
				<Accounts
					onEdit={(account) => (dialog = { kind: "account", account })}
					onDelete={(account) =>
						(dialog = {
							kind: "confirm",
							title: `Delete ${account.name}?`,
							message: "It has no transactions. A linked account in Actual isn't touched.",
							run: () => remove("account", account.id),
						})}
				/>
			{:else if tab === "assets" && data.assets.length}
				<Assets onOpen={(id) => (portfolio.assetId = id)} />
			{:else if tab === "transactions" && data.transactions.length}
				<Transactions {...rowActions} />
			{:else if tab === "overview" && data.transactions.length}
				<Overview onOpen={(id) => (portfolio.assetId = id)} />
			{:else}
				<section class="abt-card start">
					<h3>Start your portfolio</h3>
					<p>
						Record what you buy and sell, and ABT works out what you hold, what you paid and what
						it's worth now. The records are saved in this budget and sync with it. Anyone who can
						open the budget can see them.
					</p>
					<ol>
						<li class:done={data.accounts.length}>
							<button type="button" class="abt-btn" onclick={() => (dialog = { kind: "account" })}
								>Add an account</button
							>
							<span>Where you hold your investments, such as a broker.</span>
						</li>
						<li class:done={data.assets.length}>
							<button type="button" class="abt-btn" onclick={() => (dialog = { kind: "asset" })}
								>Add an asset</button
							>
							<span>A share, fund or anything else you own.</span>
						</li>
						<li>
							<button
								type="button"
								class="abt-btn"
								disabled={!canRecord}
								onclick={() => (dialog = { kind: "tx" })}>Add a transaction</button
							>
							<span>Each purchase and sale.</span>
						</li>
					</ol>
				</section>
			{/if}
		</div>
	</div>
</div>

{#if dialog?.kind === "asset"}
	<AssetDialog asset={dialog.asset} onClose={close} />
{:else if dialog?.kind === "account"}
	<AccountDialog account={dialog.account} onClose={close} />
{:else if dialog?.kind === "tx"}
	<TransactionDialog
		transaction={dialog.transaction}
		copy={dialog.copy}
		assetId={dialog.assetId}
		onClose={close}
	/>
{:else if dialog?.kind === "name"}
	<NameDialog kind={dialog.of} item={dialog.item} onClose={close} />
{:else if dialog?.kind === "import"}
	<ImportDialog plan={dialog.plan} onClose={close} />
{:else if dialog?.kind === "confirm"}
	<ConfirmDialog
		title={dialog.title}
		message={dialog.message}
		onConfirm={dialog.run}
		onClose={close}
	/>
{/if}

<style>
	.pf {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		overflow: hidden;
		/* Transparent so the Background Pattern setting (painted on ancestors) shows through. */
		background: transparent;
		color: var(--color-pageText);
	}
	/* Calendar's header, so ABT's pages share one. */
	header {
		display: flex;
		flex-wrap: wrap;
		flex-shrink: 0;
		align-items: center;
		gap: var(--abt-space-3) var(--abt-space-5);
		box-sizing: border-box;
		min-height: var(--abt-panel-header-height);
		padding: var(--abt-space-3) var(--abt-page-gutter);
		border-bottom: 1px solid var(--abt-panel-border);
	}
	h2 {
		margin: 0;
		font-size: var(--abt-text-xl);
		font-weight: 600;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--abt-space-3);
		margin-left: auto;
	}
	.body {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		container-type: inline-size;
	}
	.content {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-5);
		/* Charts grow with the page, so they don't flatten out on a wide screen. */
		--pf-plot-height: clamp(200px, 18cqi, 400px);
		padding: var(--abt-space-5) var(--abt-page-gutter) var(--abt-space-6);
	}
	p {
		margin: 0;
		line-height: 1.5;
	}
	.problem {
		color: var(--color-errorText);
	}
	.start {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-4);
		max-width: 560px;
	}
	.start h3 {
		margin: 0;
		font-size: var(--abt-text-xl);
		font-weight: 600;
	}
	ol {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-3);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--abt-space-4);
		color: var(--abt-muted);
	}
	li .abt-btn {
		width: 140px;
		flex-shrink: 0;
	}
	li.done span {
		text-decoration: line-through;
	}
</style>
