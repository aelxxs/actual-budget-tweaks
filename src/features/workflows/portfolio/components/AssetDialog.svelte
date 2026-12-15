<script lang="ts">
	import { decimalMark } from "@lib/format/currency";
	import { isoDate } from "@lib/format/months";
	import SearchField from "@lib/components/SearchField.svelte";
	import { createLogger } from "@lib/logger";
	import { TYPE_LABELS, currencyChoices } from "../lib/format";
	import { exchangeRate, latestPrice, searchAssets, type SearchResult } from "../lib/market";
	import { parseDecimal, toInput } from "../lib/numbers";
	import { baseCurrency, newId, portfolio, save } from "../lib/store.svelte";
	import type { Asset, AssetType } from "../lib/types";
	import Field from "./Field.svelte";
	import FormDialog from "./FormDialog.svelte";

	const log = createLogger("portfolio");
	const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

	const { asset, onClose }: { asset?: Asset; onClose: () => void } = $props();

	const base = baseCurrency();
	const mark = decimalMark();
	// A copy to edit; the dialog is mounted anew for each asset.
	// svelte-ignore state_referenced_locally
	const draft = $state<Asset>(
		asset
			? { ...asset }
			: {
					id: newId(),
					name: "",
					type: "etf",
					symbol: "",
					isin: "",
					exchange: "",
					currency: base,
					price: 0,
					priceDate: isoDate(),
					rate: 1,
					rateDate: "",
					archived: false,
				},
	);
	// svelte-ignore state_referenced_locally
	let price = $state(asset ? toInput(asset.price, mark) : "");
	// svelte-ignore state_referenced_locally
	let rate = $state(asset ? toInput(asset.rate, mark) : "");

	const foreign = $derived(draft.currency !== base);
	const parsedPrice = $derived(parseDecimal(price, mark));
	const parsedRate = $derived(foreign ? parseDecimal(rate, mark) : 1);
	// Recorded trades carry the currency they were made in, so it stays what it was.
	const currencyFixed = $derived(portfolio.data.transactions.some((t) => t.assetId === draft.id));
	const duplicate = $derived(
		!!draft.symbol &&
			portfolio.data.assets.some((a) => a.id !== draft.id && a.symbol === draft.symbol.trim()),
	);

	let query = $state("");
	let results = $state<SearchResult[] | null>(null);
	let searching = $state(false);
	let notice = $state("");
	// The latest lookup; an older one that answers late is dropped.
	let lookup = 0;

	async function search() {
		const text = query.trim();
		if (!text) {
			return;
		}
		const mine = ++lookup;
		searching = true;
		notice = "";
		try {
			const found = await searchAssets(text);
			if (mine === lookup) {
				results = found;
			}
		} catch (err) {
			log.warn("asset search failed", err);
			if (mine === lookup) {
				results = null;
				notice = "Search isn't available right now. You can fill in the asset yourself.";
			}
		} finally {
			if (mine === lookup) {
				searching = false;
			}
		}
	}

	async function pick(result: SearchResult) {
		const mine = ++lookup;
		const isin = query.trim().toUpperCase();
		results = null;
		searching = false;
		notice = "";
		Object.assign(draft, {
			name: result.name,
			symbol: result.symbol,
			exchange: result.exchange,
			type: result.type,
			isin: ISIN.test(isin) ? isin : "",
		});
		price = "";
		try {
			const latest = await latestPrice(result.symbol);
			if (mine !== lookup) {
				return;
			}
			draft.currency = latest.currency;
			draft.priceDate = latest.date;
			price = toInput(latest.price, mark);
			await fillRate();
		} catch (err) {
			log.warn("price lookup failed", err);
			if (mine === lookup) {
				notice = "No price found for this asset. Check the currency and enter the price yourself.";
			}
		}
	}

	async function fillRate() {
		const currency = draft.currency;
		rate = "";
		if (currency === base) {
			return;
		}
		try {
			const found = await exchangeRate(currency, base);
			if (draft.currency === currency && !rate) {
				rate = toInput(found.price, mark);
				draft.rateDate = found.date;
			}
		} catch (err) {
			log.warn("exchange rate lookup failed", err);
		}
	}

	async function submit() {
		await save("asset", {
			...$state.snapshot(draft),
			name: draft.name.trim(),
			symbol: draft.symbol.trim(),
			isin: draft.isin.trim().toUpperCase(),
			price: parsedPrice ?? 0,
			rate: parsedRate || 1,
		});
	}
</script>

<FormDialog
	title={asset ? "Edit asset" : "Add asset"}
	valid={!!draft.name.trim() && parsedPrice !== null && !!parsedRate}
	onSubmit={submit}
	{onClose}
>
	{#if !asset}
		<div class="lookup">
			<div class="lookup__row">
				<SearchField
					label="Search by name, ticker or ISIN"
					bind:value={query}
					onkeydown={(e) => {
						if (e.key === "Enter") {
							e.preventDefault();
							void search();
						}
					}}
				/>
				<button type="button" class="abt-btn" disabled={searching || !query.trim()} onclick={search}
					>{searching ? "Searching…" : "Search"}</button
				>
			</div>
			{#if results}
				<div class="lookup__results">
					{#each results as result (result.symbol)}
						<button type="button" class="abt-menu__item" onclick={() => pick(result)}>
							<span class="lookup__name">{result.name}</span>
							<span class="lookup__meta">{result.symbol} · {result.exchange}</span>
						</button>
					{:else}
						<p>Nothing found. Try the ticker, or fill in the asset yourself.</p>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
	{#if notice}
		<p role="status">{notice}</p>
	{/if}
	<Field label="Name" wide>
		<input class="abt-input" bind:value={draft.name} />
	</Field>
	<Field label="Type">
		<select class="abt-input" bind:value={draft.type}>
			{#each Object.entries(TYPE_LABELS) as [value, label] (value)}
				<option value={value as AssetType}>{label}</option>
			{/each}
		</select>
	</Field>
	<Field
		label="Yahoo Finance symbol"
		hint="Needed to update the price, e.g. VWCE.DE."
		error={duplicate ? "Another asset already uses this symbol." : null}
	>
		<input class="abt-input" bind:value={draft.symbol} />
	</Field>
	<Field label="ISIN (optional)">
		<input class="abt-input" bind:value={draft.isin} />
	</Field>
	<Field label="Exchange (optional)">
		<input class="abt-input" bind:value={draft.exchange} />
	</Field>
	<Field
		label="Currency"
		hint={currencyFixed ? "Can't change once the asset has transactions." : undefined}
	>
		<select
			class="abt-input"
			bind:value={draft.currency}
			disabled={currencyFixed}
			onchange={() => void fillRate()}
		>
			{#each currencyChoices(base, draft.currency) as code (code)}
				<option value={code}>{code}</option>
			{/each}
		</select>
	</Field>
	<Field
		label="Current price ({draft.currency})"
		error={price && parsedPrice === null ? "Enter a number." : null}
	>
		<input
			class="abt-input abt-input--num"
			inputmode="decimal"
			bind:value={price}
			oninput={() => (draft.priceDate = isoDate())}
		/>
	</Field>
	{#if foreign}
		<Field
			label="{base} per {draft.currency}"
			error={rate && !parsedRate ? "Enter a rate above zero." : null}
			wide
		>
			<input
				class="abt-input abt-input--num"
				inputmode="decimal"
				bind:value={rate}
				oninput={() => (draft.rateDate = isoDate())}
			/>
		</Field>
	{/if}
</FormDialog>

<style>
	.lookup {
		grid-column: 1 / -1;
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-3);
		padding-bottom: var(--abt-space-4);
		border-bottom: 1px solid var(--abt-line);
	}
	.lookup__row {
		display: flex;
		gap: var(--abt-space-3);
	}
	.lookup__results {
		max-height: 220px;
		overflow-y: auto;
	}
	.lookup__results .abt-menu__item {
		flex-direction: column;
		gap: var(--abt-space-1);
	}
	.lookup__name {
		font-weight: 500;
	}
	.lookup__meta {
		font-size: var(--abt-text-sm);
		color: var(--abt-muted);
	}
</style>
