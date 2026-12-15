import { calculate, query, send } from "@lib/actual/actual-api";
import { getCurrencyCode, loadCurrency } from "@lib/format/currency";
import { createLogger } from "@lib/logger";
import { UNASSIGNED, replay } from "./calculations";
import { exchangeRate, latestPrice } from "./market";
import type { ImportPlan } from "./csv";
import {
	CURRENCY_KEY,
	orderKey,
	readPortfolio,
	recordKey,
	type Kind,
	type Ordered,
	type Records,
} from "./records";
import type { Asset, PortfolioData } from "./types";

const log = createLogger("portfolio");

const EMPTY: PortfolioData = {
	currency: null,
	owners: [],
	profiles: [],
	accounts: [],
	assets: [],
	transactions: [],
};

export interface ActualAccount {
	id: string;
	name: string;
	closed: boolean;
	/** In the budget's minor units. */
	balance: number;
}

export type Tab = "overview" | "assets" | "accounts" | "transactions" | "setup";

export const portfolio = $state({
	data: EMPTY as PortfolioData,
	actualAccounts: [] as ActualAccount[],
	status: "loading" as "loading" | "ready" | "failed",
	/** "all", "owner:<id>" or "profile:<id>". */
	view: "all",
	/** The page's open tab and asset, kept for when it reopens. */
	tab: "overview" as Tab,
	assetId: null as string | null,
});

const ledger = $derived(replay(portfolio.data.transactions));
export const positions = () => ledger.positions;
export const sales = () => ledger.sales;
export const oversold = () => ledger.oversold;

/** The currency every total is in: fixed by the first record, the budget's own until then. */
export function baseCurrency(): string {
	return portfolio.data.currency ?? (getCurrencyCode() || "EUR");
}

/** The owners in view, or null for everyone. */
export function ownersInView(): Set<string> | null {
	const [kind, id] = portfolio.view.split(":");
	const { owners, profiles } = portfolio.data;
	if (kind === "owner" && owners.some((owner) => owner.id === id)) {
		return new Set([id]);
	}
	const profile = kind === "profile" && profiles.find((p) => p.id === id);
	return profile ? new Set(profile.ownerIds) : null;
}

export function ownerName(id: string): string {
	if (id === UNASSIGNED) {
		return "Unassigned";
	}
	return portfolio.data.owners.find((owner) => owner.id === id)?.name ?? "Unknown owner";
}

/** An id that also works over plain http, where crypto.randomUUID doesn't exist. */
export function newId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Bumped by each write, so a read that started before it can't put the old records back.
let writes = 0;

async function loadActualAccounts(): Promise<ActualAccount[]> {
	const rows = await query("accounts", { select: ["id", "name", "closed"] });
	// Only linked accounts show a balance, so only those are added up.
	const linked = new Set(portfolio.data.accounts.map((account) => account.actualAccountId));
	return Promise.all(
		rows.map(async ({ id, name, closed }) => ({
			id,
			name,
			closed,
			balance: linked.has(id)
				? ((await calculate(
						"transactions",
						{ $sum: "$amount" },
						{ filter: { account: id }, options: { splits: "none" } },
					)) ?? 0)
				: 0,
		})),
	);
}

/** Linked accounts go by their name in Actual; the saved one is for when that account is gone. */
function withActualNames(data: PortfolioData): PortfolioData {
	const names = new Map(portfolio.actualAccounts.map(({ id, name }) => [id, name]));
	const accounts = data.accounts.map((account) => ({
		...account,
		name: names.get(account.actualAccountId ?? "") ?? account.name,
	}));
	return { ...data, accounts: accounts.sort((a, b) => a.name.localeCompare(b.name)) };
}

async function refreshActualAccounts(): Promise<void> {
	try {
		portfolio.actualAccounts = await loadActualAccounts();
		portfolio.data = withActualNames(portfolio.data);
	} catch (err) {
		log.warn("failed to read Actual's accounts", err);
	}
}

export async function load(): Promise<void> {
	try {
		await loadCurrency();
		let started: number;
		let prefs: Record<string, string | null | undefined>;
		do {
			started = writes;
			prefs = await send<Record<string, string | null | undefined>>("preferences/get");
		} while (started !== writes);
		portfolio.data = withActualNames(readPortfolio(prefs));
		portfolio.status = "ready";
	} catch (err) {
		log.error("failed to load", err);
		if (portfolio.status === "loading") {
			portfolio.status = "failed";
		}
		return;
	}
	await refreshActualAccounts();
}

/** Starts from nothing, so a page opened on another budget never shows the last one's records. */
export function reset(): void {
	portfolio.data = EMPTY;
	portfolio.actualAccounts = [];
	portfolio.status = "loading";
}

async function write(id: string, value: unknown): Promise<void> {
	writes++;
	// Actual can't delete a preference row, so a removed record is an empty one.
	await send("preferences/save", { id, value: value === null ? null : JSON.stringify(value) });
	writes++;
}

/** Saves a record to the budget. Only ever called from something the user did. */
export async function save<K extends Kind>(kind: K, item: Records[K]): Promise<void> {
	if (!portfolio.data.currency && (kind === "asset" || kind === "tx")) {
		await write(CURRENCY_KEY, baseCurrency());
	}
	await write(recordKey(kind, item.id), item);
	await load();
}

export async function remove(kind: Kind, id: string): Promise<void> {
	await write(recordKey(kind, id), null);
	await load();
}

export async function setCurrency(code: string): Promise<void> {
	await write(CURRENCY_KEY, code);
	await load();
}

/** Puts owners or profiles in the order of `ids`, on screen right away. */
export async function setOrder(kind: Ordered, ids: string[]): Promise<void> {
	const arrange = <T extends { id: string }>(items: T[]) =>
		[...items].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
	if (kind === "owner") {
		portfolio.data.owners = arrange(portfolio.data.owners);
	} else {
		portfolio.data.profiles = arrange(portfolio.data.profiles);
	}
	try {
		await write(orderKey(kind), ids);
	} finally {
		await load();
	}
}

/** Saves what an import adds and changes, what others refer to first. */
export async function saveImport(plan: ImportPlan): Promise<void> {
	try {
		if (!portfolio.data.currency) {
			await write(CURRENCY_KEY, plan.currency);
		}
		for (const [kind, items] of [
			["owner", plan.owners],
			["account", plan.accounts],
			["asset", plan.assets],
			["tx", plan.transactions],
		] as const) {
			for (const item of items) {
				await write(recordKey(kind, item.id), item);
			}
		}
	} finally {
		await load();
	}
}

/** Deletes an asset with its transactions, those first so a failure can't leave them orphaned. */
export async function removeAsset(id: string): Promise<void> {
	try {
		for (const tx of portfolio.data.transactions.filter((t) => t.assetId === id)) {
			await write(recordKey("tx", tx.id), null);
		}
		await write(recordKey("asset", id), null);
	} finally {
		await load();
	}
}

export interface PriceUpdate {
	updated: number;
	failed: string[];
	/** Assets without a symbol, which only change by hand. */
	manual: number;
}

/** Fetches the latest price and exchange rate of every active asset and saves them. */
export async function updatePrices(): Promise<PriceUpdate> {
	const base = baseCurrency();
	const active = portfolio.data.assets.filter((asset) => !asset.archived);
	const priced = active.filter((asset) => asset.symbol);
	const rates = new Map<string, Promise<{ date: string; price: number }>>();
	const rateFor = (currency: string) => {
		const found = rates.get(currency) ?? exchangeRate(currency, base);
		rates.set(currency, found);
		return found;
	};
	const failed: string[] = [];
	const refreshed = await Promise.all(
		priced.map(async (asset): Promise<Asset | null> => {
			try {
				const { currency, price, date } = await latestPrice(asset.symbol);
				// A different currency means the symbol no longer means this asset.
				if (currency !== asset.currency) {
					throw new Error(`${asset.symbol} is quoted in ${currency}, not ${asset.currency}`);
				}
				const next = { ...$state.snapshot(asset), price, priceDate: date };
				if (currency === base) {
					return next;
				}
				const rate = await rateFor(currency);
				return { ...next, rate: rate.price, rateDate: rate.date };
			} catch (err) {
				log.warn("price update failed", err);
				failed.push(asset.name);
				return null;
			}
		}),
	);
	try {
		for (const asset of refreshed) {
			if (asset) {
				await write(recordKey("asset", asset.id), asset);
			}
		}
	} finally {
		await load();
	}
	return {
		updated: refreshed.filter(Boolean).length,
		failed,
		manual: active.length - priced.length,
	};
}
