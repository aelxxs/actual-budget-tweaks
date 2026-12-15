<script lang="ts">
	import { decimalMark, fmtAmount } from "@lib/format/currency";
	import { isoDate } from "@lib/format/months";
	import { createLogger } from "@lib/logger";
	import {
		EPSILON,
		UNASSIGNED,
		breaksSales,
		netTotal,
		profitsBy,
		replay,
	} from "../lib/calculations";
	import { currencyChoices, fmtQuantity } from "../lib/format";
	import { exchangeRate, priceOn } from "../lib/market";
	import { parseDecimal, toInput } from "../lib/numbers";
	import { baseCurrency, newId, portfolio, positions, save } from "../lib/store.svelte";
	import type { Allocation, Transaction } from "../lib/types";
	import Field from "./Field.svelte";
	import FormDialog from "./FormDialog.svelte";
	import Result from "./Result.svelte";

	const log = createLogger("portfolio");
	const SPLIT = "split";

	const {
		transaction,
		copy = false,
		assetId = "",
		onClose,
	}: {
		transaction?: Transaction;
		/** Starts a new transaction from `transaction`. */
		copy?: boolean;
		assetId?: string;
		onClose: () => void;
	} = $props();

	const base = baseCurrency();
	const mark = decimalMark();
	// Reloads while the dialog is open; the lists below only need what was there when it opened.
	const data = $derived(portfolio.data);
	const editing = $derived(!!transaction && !copy);

	// The dialog is mounted anew for each transaction, so its props are only starting values.
	// svelte-ignore state_referenced_locally
	const from = transaction;
	const start = portfolio.data;
	// svelte-ignore state_referenced_locally
	const id = from && !copy ? from.id : newId();
	const accounts = start.accounts.filter((a) => !a.archived || a.id === from?.accountId);
	const assets = start.assets.filter((a) => !a.archived || a.id === from?.assetId);
	const number = (value: number | undefined) => (value ? toInput(value, mark) : "");

	// svelte-ignore state_referenced_locally
	const firstAsset = from?.assetId ?? (assetId || (assets.length === 1 ? assets[0].id : ""));
	const form = $state({
		accountId: from?.accountId ?? (accounts.length === 1 ? accounts[0].id : ""),
		assetId: firstAsset,
		side: from?.side ?? "buy",
		date: from?.date ?? isoDate(),
		settlementDate: from?.settlementDate ?? "",
		quantity: number(from?.quantity),
		unitPrice: from ? toInput(from.unitPrice, mark) : "",
		currency: from?.currency ?? start.assets.find((a) => a.id === firstAsset)?.currency ?? base,
		rate: number(from?.rate),
		brokerage: number(from?.costs.brokerage),
		tax: number(from?.costs.tax),
		other: number(from?.costs.other),
		otherLabel: from?.costs.otherLabel ?? "",
		reference: from?.reference ?? "",
		notes: from?.notes ?? "",
		owner: ownerChoice(from?.allocations) ?? UNASSIGNED,
		split: Object.fromEntries(
			(from?.allocations ?? []).map((a) => [a.ownerId, toInput(a.quantity, mark)]),
		) as Record<string, string>,
	});
	// A suggestion never replaces what was typed, or what's already recorded.
	let priceTyped = $state(!!from);
	let rateTyped = $state(!!from);

	function ownerChoice(allocations?: Allocation[]): string | null {
		if (!allocations?.length) {
			return null;
		}
		return allocations.length > 1 ? SPLIT : allocations[0].ownerId;
	}

	const asset = $derived(data.assets.find((a) => a.id === form.assetId));
	const foreign = $derived(form.currency !== base);
	const parse = (text: string) => (text.trim() ? parseDecimal(text, mark) : 0);
	const quantity = $derived(parse(form.quantity));
	const unitPrice = $derived(form.unitPrice.trim() ? parseDecimal(form.unitPrice, mark) : null);
	const rate = $derived(foreign ? parse(form.rate) : 1);
	const costs = $derived({
		brokerage: parse(form.brokerage),
		tax: parse(form.tax),
		other: parse(form.other),
	});
	const split = $derived(
		[...data.owners.map((o) => o.id), UNASSIGNED].map((ownerId) => ({
			ownerId,
			quantity: parse(form.split[ownerId] ?? ""),
		})),
	);
	const unsplit = $derived(
		(quantity ?? 0) - split.reduce((total, part) => total + (part.quantity ?? 0), 0),
	);

	const draft = $derived.by((): Transaction | null => {
		if (
			!form.accountId ||
			!asset ||
			!form.date ||
			!quantity ||
			unitPrice === null ||
			!rate ||
			costs.brokerage === null ||
			costs.tax === null ||
			costs.other === null
		) {
			return null;
		}
		let allocations: Allocation[] = [];
		if (form.owner === SPLIT) {
			if (Math.abs(unsplit) > EPSILON || split.some((part) => part.quantity === null)) {
				return null;
			}
			allocations = split.flatMap((part) =>
				part.quantity ? [{ ownerId: part.ownerId, quantity: part.quantity }] : [],
			);
		} else if (form.owner !== UNASSIGNED) {
			allocations = [{ ownerId: form.owner, quantity }];
		}
		return {
			id,
			accountId: form.accountId,
			assetId: form.assetId,
			side: form.side,
			date: form.date,
			settlementDate: form.settlementDate,
			quantity,
			unitPrice,
			currency: form.currency,
			rate,
			costs: {
				brokerage: costs.brokerage,
				tax: costs.tax,
				other: costs.other,
				otherLabel: form.otherLabel.trim(),
			},
			allocations,
			reference: form.reference.trim(),
			notes: form.notes.trim(),
			createdAt: editing && from ? from.createdAt : Date.now(),
		};
	});
	const withDraft = $derived(
		draft ? [...data.transactions.filter((t) => t.id !== draft.id), draft] : data.transactions,
	);
	const impossible = $derived(breaksSales(data.transactions, withDraft));
	const profit = $derived(
		draft?.side === "sell" && !impossible
			? profitsBy("transactionId", replay(withDraft).sales).get(draft.id)
			: undefined,
	);
	const held = $derived(
		positions()
			.filter((p) => p.accountId === form.accountId && p.assetId === form.assetId)
			.reduce((total, p) => total + p.quantity, 0),
	);

	// The latest lookup; an older one that answers late is dropped.
	let lookup = 0;
	async function suggest() {
		const mine = ++lookup;
		const { date, currency } = form;
		const current = () => mine === lookup;
		if (!date || date > isoDate()) {
			return;
		}
		const tasks: Promise<void>[] = [];
		if (!priceTyped && asset?.symbol && asset.currency === currency) {
			tasks.push(
				priceOn(asset.symbol, date).then((found) => {
					if (current() && !priceTyped && found.point && found.currency === currency) {
						form.unitPrice = toInput(found.point.price, mark);
					}
				}),
			);
		}
		if (!rateTyped && currency !== base) {
			tasks.push(
				exchangeRate(currency, base, date).then((found) => {
					if (current() && !rateTyped) {
						form.rate = toInput(found.price, mark);
					}
				}),
			);
		}
		for (const result of await Promise.allSettled(tasks)) {
			if (result.status === "rejected") {
				log.warn("price suggestion failed", result.reason);
			}
		}
	}

	function onAsset() {
		form.currency = asset?.currency ?? base;
		priceTyped = false;
		form.unitPrice = "";
		onCurrency();
	}
	function onCurrency() {
		rateTyped = false;
		form.rate = "";
		void suggest();
	}
	function onAccount() {
		const owner = data.accounts.find((a) => a.id === form.accountId)?.ownerId;
		if (!editing && form.owner !== SPLIT && data.owners.some((o) => o.id === owner)) {
			form.owner = owner ?? UNASSIGNED;
		}
	}

	// svelte-ignore state_referenced_locally
	if (!from) {
		onAccount();
		if (form.assetId) {
			void suggest();
		}
	}

	const bad = (text: string, value: number | null) =>
		text.trim() && value === null ? "Enter a number." : null;
</script>

<FormDialog
	title={editing ? "Edit transaction" : "Add transaction"}
	valid={!!draft && !impossible}
	onSubmit={async () => {
		if (draft) {
			await save("tx", $state.snapshot(draft));
		}
	}}
	{onClose}
>
	<Field label="Account">
		<select class="abt-input" bind:value={form.accountId} onchange={onAccount}>
			<option value="" disabled>Choose an account</option>
			{#each accounts as account (account.id)}
				<option value={account.id}>{account.name}</option>
			{/each}
		</select>
	</Field>
	<Field label="Asset">
		<select class="abt-input" bind:value={form.assetId} onchange={onAsset}>
			<option value="" disabled>Choose an asset</option>
			{#each assets as item (item.id)}
				<option value={item.id}>{item.name}</option>
			{/each}
		</select>
	</Field>
	<div class="wide abt-repel">
		<div class="abt-seg" role="group" aria-label="Buy or sell">
			<button type="button" aria-pressed={form.side === "buy"} onclick={() => (form.side = "buy")}
				>Buy</button
			>
			<button type="button" aria-pressed={form.side === "sell"} onclick={() => (form.side = "sell")}
				>Sell</button
			>
		</div>
		{#if form.accountId && asset}
			<span class="quiet">
				Held in this account now: <span class="abt-privacy-number">{fmtQuantity(held)}</span>
			</span>
		{/if}
	</div>
	<Field label="Trade date">
		<input class="abt-input" type="date" bind:value={form.date} onchange={() => void suggest()} />
	</Field>
	<Field label="Settlement date (optional)">
		<input class="abt-input" type="date" bind:value={form.settlementDate} />
	</Field>
	<Field label="Quantity" error={bad(form.quantity, quantity)}>
		<input class="abt-input abt-input--num" inputmode="decimal" bind:value={form.quantity} />
	</Field>
	<Field
		label="Price per unit ({form.currency})"
		hint={!priceTyped && form.unitPrice ? "Closing price on this date. Check it." : undefined}
		error={bad(form.unitPrice, unitPrice)}
	>
		<input
			class="abt-input abt-input--num"
			inputmode="decimal"
			bind:value={form.unitPrice}
			oninput={() => (priceTyped = true)}
		/>
	</Field>
	<Field label="Currency">
		<select class="abt-input" bind:value={form.currency} onchange={onCurrency}>
			{#each currencyChoices(base, form.currency, asset?.currency ?? "") as code (code)}
				<option value={code}>{code}</option>
			{/each}
		</select>
	</Field>
	{#if foreign}
		<Field
			label="{base} per {form.currency}"
			hint={!rateTyped && form.rate ? "Market rate on this date. Check it." : undefined}
			error={bad(form.rate, rate)}
		>
			<input
				class="abt-input abt-input--num"
				inputmode="decimal"
				bind:value={form.rate}
				oninput={() => (rateTyped = true)}
			/>
		</Field>
	{:else}
		<span></span>
	{/if}
	<Field label="Brokerage fee ({form.currency})" error={bad(form.brokerage, costs.brokerage)}>
		<input class="abt-input abt-input--num" inputmode="decimal" bind:value={form.brokerage} />
	</Field>
	<Field label="Stock-exchange tax ({form.currency})" error={bad(form.tax, costs.tax)}>
		<input class="abt-input abt-input--num" inputmode="decimal" bind:value={form.tax} />
	</Field>
	<Field label="Other cost ({form.currency})" error={bad(form.other, costs.other)}>
		<input class="abt-input abt-input--num" inputmode="decimal" bind:value={form.other} />
	</Field>
	<Field label="What the other cost is for">
		<input class="abt-input" bind:value={form.otherLabel} />
	</Field>
	{#if data.owners.length}
		<Field label="Owner" wide>
			<select class="abt-input" bind:value={form.owner}>
				<option value={UNASSIGNED}>Unassigned</option>
				{#each data.owners as owner (owner.id)}
					<option value={owner.id}>{owner.name}</option>
				{/each}
				<option value={SPLIT}>Split between owners…</option>
			</select>
		</Field>
		{#if form.owner === SPLIT}
			{#each [...data.owners, { id: UNASSIGNED, name: "Unassigned" }] as owner (owner.id)}
				<Field
					label="{owner.name}, units"
					error={bad(form.split[owner.id] ?? "", parse(form.split[owner.id] ?? ""))}
				>
					<input
						class="abt-input abt-input--num"
						inputmode="decimal"
						bind:value={form.split[owner.id]}
					/>
				</Field>
			{/each}
			{#if Math.abs(unsplit) > EPSILON}
				<p class="problem">
					{unsplit > 0
						? `${fmtQuantity(unsplit)} units still to divide.`
						: `${fmtQuantity(-unsplit)} units too many divided.`}
				</p>
			{/if}
		{/if}
	{/if}
	<Field label="Reference (optional)">
		<input class="abt-input" bind:value={form.reference} />
	</Field>
	<Field label="Notes (optional)">
		<input class="abt-input" bind:value={form.notes} />
	</Field>
	{#if impossible}
		<p class="problem" role="alert">
			This would sell more than the owner holds in this account on that date. Check the quantity,
			date, account and owner.
		</p>
	{/if}
	{#if draft}
		<div class="wide abt-repel total">
			<span>{draft.side === "buy" ? "Total paid" : "Total received"}</span>
			<span class="abt-num">
				<span class="abt-privacy-number">{fmtAmount(netTotal(draft), draft.currency)}</span>
				{#if foreign}
					<span class="quiet abt-privacy-number"
						>{fmtAmount(netTotal(draft) * draft.rate, base)}</span
					>
				{/if}
			</span>
		</div>
		{#if profit}
			<div class="wide abt-repel profit">
				<span>
					Net profit
					<span class="quiet">After all costs, selling the oldest units first</span>
				</span>
				<span class="abt-num amount"><Result {...profit} currency={base} /></span>
			</div>
		{/if}
	{/if}
</FormDialog>

<style>
	.wide {
		grid-column: 1 / -1;
	}
	.quiet {
		font-size: var(--abt-text-sm);
		font-weight: 400;
		color: var(--abt-muted);
	}
	.problem {
		color: var(--color-errorText);
	}
	.profit {
		font-size: var(--abt-text-md);
		font-weight: 600;
	}
	.profit .quiet {
		display: block;
	}
	.amount {
		text-align: right;
	}
	.total {
		padding-top: var(--abt-space-4);
		border-top: 1px solid var(--abt-line);
		font-size: var(--abt-text-md);
		font-weight: 600;
	}
</style>
