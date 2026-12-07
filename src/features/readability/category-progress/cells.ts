import { readCell } from "@lib/actual/budget-cells";
import { UUID } from "@lib/ids";

// Shared by the progress rings and the balance status pills, so both read one cache.

export const BALANCE_CELL_RE = new RegExp(`^(budget\\d{6})!leftover-(${UUID})$`);
const CACHE_MS = 15000;

export interface CatCells {
	budgeted: number;
	spent: number; // positive cents
	balance: number;
	hasGoal: boolean;
	/** A #goal, met over many months by the balance rather than by one month's budget. */
	longGoal: boolean;
	/** Cents still needed for this month's goal; 0 when there's no goal or it's met. */
	goalShortfall: number;
	/** Rolls its overspending into next month, which Actual doesn't count as overspent. */
	carryover: boolean;
	fetchedAt: number;
}

const cellCache = new Map<string, CatCells>();
const inflight = new Map<string, { promise: Promise<CatCells>; startedAt: number }>();
/**
 * When each category's cells last changed, as `sheet:categoryId`; anything fetched before then is
 * out of date. Per category, so one edit (or Actual filling a cell as the page loads) doesn't
 * re-read the whole month.
 */
const cellStaleSince = new Map<string, number>();

/** Marks categories whose cells changed, as `sheet:categoryId` (BudgetTableChange.changedCells). */
export function markCellsStale(keys: Iterable<string>): void {
	const now = Date.now();
	for (const key of keys) {
		cellStaleSince.set(key, now);
	}
}

export function fetchCells(sheet: string, catId: string, force?: boolean): Promise<CatCells> {
	const key = `${sheet}:${catId}`;
	const since = cellStaleSince.get(key) ?? 0;
	const cached = cellCache.get(key);
	if (!force && cached && cached.fetchedAt >= since && Date.now() - cached.fetchedAt < CACHE_MS) {
		return Promise.resolve(cached);
	}
	const pending = inflight.get(key);
	if (!force && pending && pending.startedAt >= since) {
		return pending.promise;
	}

	const entry = { startedAt: Date.now() } as { startedAt: number; promise: Promise<CatCells> };
	const { startedAt } = entry;
	entry.promise = (async () => {
		const [budgeted, sumAmount, balance, goal, longGoal, carryover] = await Promise.all([
			readCell(sheet, `budget-${catId}`, 0),
			readCell(sheet, `sum-amount-${catId}`, 0),
			readCell(sheet, `leftover-${catId}`, 0),
			readCell(sheet, `goal-${catId}`, 0),
			readCell(sheet, `long-goal-${catId}`, 0),
			readCell(sheet, `carryover-${catId}`, 0),
		]);
		// Same rule as Actual's balance pill: long goals compare the balance.
		const funded = longGoal === 1 ? balance : budgeted;
		const data: CatCells = {
			budgeted,
			spent: Math.max(0, -sumAmount),
			balance,
			hasGoal: goal > 0,
			longGoal: longGoal === 1,
			goalShortfall: goal > 0 ? Math.max(0, goal - funded) : 0,
			carryover: carryover === 1,
			// When it was requested, so a change during the request still counts as newer.
			fetchedAt: startedAt,
		};
		cellCache.set(key, data);
		// A forced fetch may have replaced this one; only clear our own entry.
		if (inflight.get(key) === entry) {
			inflight.delete(key);
		}
		return data;
	})();
	inflight.set(key, entry);
	return entry.promise;
}

export function clearCellCache(): void {
	cellCache.clear();
	cellStaleSince.clear();
}
