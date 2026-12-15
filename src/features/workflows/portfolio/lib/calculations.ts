import type { Allocation, Asset, Holding, Position, PricePoint, Sale, Transaction } from "./types";

/** The owner of units nobody was assigned. */
export const UNASSIGNED = "";
/** Below this, a quantity is rounding left over from fractional units. */
export const EPSILON = 1e-8;

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

export function totalCosts(tx: Transaction): number {
	return tx.costs.brokerage + tx.costs.tax + tx.costs.other;
}

/** What a purchase cost or a sale brought in, costs included, in the transaction's currency. */
export function netTotal(tx: Transaction): number {
	const gross = tx.quantity * tx.unitPrice;
	return tx.side === "sell" ? gross - totalCosts(tx) : gross + totalCosts(tx);
}

export function allocationsOf(tx: Transaction): Allocation[] {
	return tx.allocations.length ? tx.allocations : [{ ownerId: UNASSIGNED, quantity: tx.quantity }];
}

/** The part of a transaction that belongs to `owners` (null for everyone), or null if none does. */
export function scopeToOwners(tx: Transaction, owners: Set<string> | null): Transaction | null {
	if (!owners) {
		return tx;
	}
	const allocations = allocationsOf(tx).filter((a) => owners.has(a.ownerId));
	const quantity = sum(allocations.map((a) => a.quantity));
	if (quantity <= EPSILON || tx.quantity <= 0) {
		return null;
	}
	const part = quantity / tx.quantity;
	const costs = {
		...tx.costs,
		brokerage: tx.costs.brokerage * part,
		tax: tx.costs.tax * part,
		other: tx.costs.other * part,
	};
	return { ...tx, allocations, quantity, costs };
}

/** Oldest first. Within a day purchases come first, so buying and selling on one day works out. */
export function byDate(a: Transaction, b: Transaction): number {
	return (
		a.date.localeCompare(b.date) ||
		(a.side === b.side ? 0 : a.side === "buy" ? -1 : 1) ||
		a.createdAt - b.createdAt ||
		a.id.localeCompare(b.id)
	);
}

interface Ledger {
	positions: Position[];
	sales: Sale[];
	/** Sales of more units than their owner held in that account at the time. */
	oversold: string[];
}

/** Replays every transaction into what's held now, selling the oldest units first. */
export function replay(transactions: Transaction[]): Ledger {
	type Lot = { quantity: number; unitCost: number };
	const held = new Map<string, { key: Omit<Position, "quantity" | "cost">; lots: Lot[] }>();
	const sales: Sale[] = [];
	const oversold = new Set<string>();

	for (const tx of [...transactions].sort(byDate)) {
		for (const { ownerId, quantity } of allocationsOf(tx)) {
			if (quantity <= EPSILON || tx.quantity <= 0) {
				continue;
			}
			const id = JSON.stringify([tx.accountId, tx.assetId, ownerId]);
			const entry = held.get(id) ?? {
				key: { accountId: tx.accountId, assetId: tx.assetId, ownerId },
				lots: [],
			};
			held.set(id, entry);
			if (tx.side === "buy") {
				const unitCost = (tx.unitPrice + totalCosts(tx) / tx.quantity) * tx.rate;
				entry.lots.push({ quantity, unitCost });
				continue;
			}
			const unitProceeds = (netTotal(tx) / tx.quantity) * tx.rate;
			// Units nobody held have no cost to compare with, so they count on neither side.
			const sale = { transactionId: tx.id, assetId: tx.assetId, ownerId, proceeds: 0, cost: 0 };
			let left = quantity;
			while (left > EPSILON && entry.lots.length) {
				const lot = entry.lots[0];
				const used = Math.min(left, lot.quantity);
				sale.proceeds += used * unitProceeds;
				sale.cost += used * lot.unitCost;
				lot.quantity -= used;
				left -= used;
				if (lot.quantity <= EPSILON) {
					entry.lots.shift();
				}
			}
			if (left > EPSILON) {
				oversold.add(tx.id);
			}
			if (quantity - left > EPSILON) {
				sales.push(sale);
			}
		}
	}

	const positions = [...held.values()]
		.map(({ key, lots }) => ({
			...key,
			quantity: sum(lots.map((lot) => lot.quantity)),
			cost: sum(lots.map((lot) => lot.quantity * lot.unitCost)),
		}))
		.filter((position) => position.quantity > EPSILON);
	return { positions, sales, oversold: [...oversold] };
}

/** Whether going from `before` to `after` leaves a sale without the units it sold. */
export function breaksSales(before: Transaction[], after: Transaction[]): boolean {
	const already = new Set(replay(before).oversold);
	return replay(after).oversold.some((id) => !already.has(id));
}

export interface Profit {
	result: number;
	cost: number;
}

/** What `owners` (null for everyone) made on sales, per transaction or per asset. */
export function profitsBy(
	key: "transactionId" | "assetId",
	sales: Sale[],
	owners: Set<string> | null = null,
): Map<string, Profit> {
	const found = new Map<string, Profit>();
	for (const sale of sales) {
		if (owners && !owners.has(sale.ownerId)) {
			continue;
		}
		const profit = found.get(sale[key]) ?? { result: 0, cost: 0 };
		profit.result += sale.proceeds - sale.cost;
		profit.cost += sale.cost;
		found.set(sale[key], profit);
	}
	return found;
}

export function totalProfit(profits: Iterable<Profit>): Profit {
	const list = [...profits];
	return { result: sum(list.map((p) => p.result)), cost: sum(list.map((p) => p.cost)) };
}

export function valueOf(position: Position, asset: Asset): number {
	return position.quantity * asset.price * asset.rate;
}

/** Positions added up per asset, largest first. */
export function holdings(
	positions: Position[],
	assets: Asset[],
	owners: Set<string> | null = null,
): Holding[] {
	const byId = new Map(assets.map((asset) => [asset.id, asset]));
	const found = new Map<string, Holding>();
	for (const position of positions) {
		const asset = byId.get(position.assetId);
		if (!asset || (owners && !owners.has(position.ownerId))) {
			continue;
		}
		const holding = found.get(asset.id) ?? {
			assetId: asset.id,
			quantity: 0,
			cost: 0,
			value: 0,
			positions: [],
		};
		holding.quantity += position.quantity;
		holding.cost += position.cost;
		holding.value += valueOf(position, asset);
		holding.positions.push(position);
		found.set(asset.id, holding);
	}
	return [...found.values()].sort((a, b) => b.value - a.value);
}

export function totals(list: Holding[]): { value: number; cost: number; result: number } {
	const value = sum(list.map((h) => h.value));
	const cost = sum(list.map((h) => h.cost));
	return { value, cost, result: value - cost };
}

/** A result as a share of what it cost, or null when nothing was paid. */
export function resultShare(result: number, cost: number): number | null {
	return cost > 0 ? result / cost : null;
}

/** Average growth per year between the first and last price, or null without a year of prices. */
export function yearlyGrowth(points: PricePoint[]): number | null {
	const first = points[0];
	const last = points.at(-1);
	if (!first || !last || first.price <= 0) {
		return null;
	}
	const days = (Date.parse(last.date) - Date.parse(first.date)) / 86_400_000;
	return days >= 365 ? (last.price / first.price) ** (365.2425 / days) - 1 : null;
}

const DAY = 86_400_000;

/** Every day from `from` to `to`, or every week over more than two years, always ending on `to`. */
export function datesBetween(from: string, to: string): string[] {
	const start = Date.parse(from);
	const end = Date.parse(to);
	const step = (end - start) / DAY > 730 ? 7 * DAY : DAY;
	const dates: string[] = [];
	for (let at = start; at < end; at += step) {
		dates.push(new Date(at).toISOString().slice(0, 10));
	}
	return start <= end ? [...dates, to] : [];
}

/** Reads the last price on or before each date asked for, which have to come in order. */
function follow(points: PricePoint[]): (date: string) => number {
	const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
	let i = 0;
	return (date) => {
		while (i + 1 < sorted.length && sorted[i + 1].date <= date) {
			i++;
		}
		return sorted[i]?.price ?? 0;
	};
}

/** Market prices with the saved one added where it's newer, or the recorded ones without any. */
function pricesFor(
	market: PricePoint[] | undefined,
	saved: PricePoint,
	recorded: PricePoint[],
): PricePoint[] {
	if (!market?.length) {
		return saved.date ? [...recorded, saved] : recorded.length ? recorded : [saved];
	}
	return saved.date >= market[market.length - 1].date ? [...market, saved] : market;
}

/**
 * What the units held were worth on each date, in the portfolio currency. `prices` is keyed by
 * asset and `rates` by currency; whatever is missing follows the prices in the transactions.
 */
export function valueHistory(
	transactions: Transaction[],
	assets: Asset[],
	dates: string[],
	prices: Map<string, PricePoint[]>,
	rates: Map<string, PricePoint[]>,
	base: string,
): PricePoint[] {
	const ordered = [...transactions].sort(byDate);
	const tracked = new Map(
		assets.map((asset) => {
			const own = ordered.filter((tx) => tx.assetId === asset.id && tx.currency === asset.currency);
			const price = follow(
				pricesFor(
					prices.get(asset.id),
					{ date: asset.priceDate, price: asset.price },
					own.map((tx) => ({ date: tx.date, price: tx.unitPrice })),
				),
			);
			const rate =
				asset.currency === base
					? () => 1
					: follow(
							pricesFor(
								rates.get(asset.currency),
								{ date: asset.rateDate, price: asset.rate },
								own.map((tx) => ({ date: tx.date, price: tx.rate })),
							),
						);
			return [asset.id, { price, rate, held: new Map<string, number>() }];
		}),
	);
	let next = 0;
	return dates.map((date) => {
		for (; next < ordered.length && ordered[next].date <= date; next++) {
			const tx = ordered[next];
			const held = tracked.get(tx.assetId)?.held;
			for (const { ownerId, quantity } of held ? allocationsOf(tx) : []) {
				const id = JSON.stringify([tx.accountId, ownerId]);
				const units = (held?.get(id) ?? 0) + (tx.side === "buy" ? quantity : -quantity);
				held?.set(id, Math.max(0, units));
			}
		}
		const worth = [...tracked.values()].map(({ price, rate, held }) => {
			const units = sum([...held.values()]);
			const unitValue = price(date) * rate(date);
			return units > EPSILON ? units * unitValue : 0;
		});
		return { date, price: sum(worth) };
	});
}
