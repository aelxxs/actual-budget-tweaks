import type { Allocation, Asset, Holding, Position, PricePoint, Transaction } from "./types";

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
	/** Sales of more units than their owner held in that account at the time. */
	oversold: string[];
}

/** Replays every transaction into what's held now, selling the oldest units first. */
export function replay(transactions: Transaction[]): Ledger {
	type Lot = { quantity: number; unitCost: number };
	const held = new Map<string, { key: Omit<Position, "quantity" | "cost">; lots: Lot[] }>();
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
			let left = quantity;
			while (left > EPSILON && entry.lots.length) {
				const lot = entry.lots[0];
				const used = Math.min(left, lot.quantity);
				lot.quantity -= used;
				left -= used;
				if (lot.quantity <= EPSILON) {
					entry.lots.shift();
				}
			}
			if (left > EPSILON) {
				oversold.add(tx.id);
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
	return { positions, oversold: [...oversold] };
}

/** Whether going from `before` to `after` leaves a sale without the units it sold. */
export function breaksSales(before: Transaction[], after: Transaction[]): boolean {
	const already = new Set(replay(before).oversold);
	return replay(after).oversold.some((id) => !already.has(id));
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
