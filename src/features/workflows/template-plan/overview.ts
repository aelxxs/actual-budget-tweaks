import type { BudgetMove } from "@lib/actual/budget-moves";
import { scheduleAmount, scheduleAmountText } from "@lib/actual/schedules";
import type { Category } from "@lib/actual/templates/priority-plan";
import type { TemplateEntry } from "@lib/actual/templates/templates";
import { amountToCents } from "@lib/format/currency";
import { addMonths, currentMonth, isoDate, parseMonth } from "@lib/format/months";
import type { GoalDefEntry, Schedule } from "@lib/types/actual-schema";
import type {
	LongGoalRow,
	MonthTrend,
	OverviewCategoryRow,
	OverviewData,
	OverviewIncome,
	OverviewSchedule,
} from "./state.svelte";

type Cells = Map<string, number>;

const TREND_MONTHS = 6;
const SCHEDULE_DAYS = 30;
const MAX_SCHEDULES = 12;
/** Rows before today, so a busy or overdue month leaves room for what's next. */
const MAX_PAST = 5;

export const monthCellNames = (cats: Category[], tracking = false): string[] => [
	"to-budget",
	"total-income",
	"total-budgeted",
	"available-funds",
	"last-month-overspent",
	"buffered-selected",
	...(tracking ? ["total-budget-income", "total-spent", "real-saved", "total-saved"] : []),
	...cats.flatMap((c) => [
		`sum-amount-${c.id}`,
		`leftover-${c.id}`,
		`budget-${c.id}`,
		`goal-${c.id}`,
		`long-goal-${c.id}`,
		`carryover-${c.id}`,
	]),
];

export const trendCellNames = (cats: Category[], tracking = false): string[] => [
	"to-budget",
	"total-income",
	"total-budgeted",
	...(tracking ? ["total-spent"] : []),
	...cats.map((c) => `sum-amount-${c.id}`),
];

/** The months the trend covers, oldest first, ending with `monthKey`. */
export const trendMonths = (monthKey: string): string[] =>
	Array.from({ length: TREND_MONTHS }, (_, i) => addMonths(monthKey, i - TREND_MONTHS + 1));

function spentIn(cats: Category[], cells: Cells): number {
	let spent = 0;
	for (const cat of cats) {
		const sum = cells.get(`sum-amount-${cat.id}`) ?? 0;
		if (sum < 0) {
			spent -= sum;
		}
	}
	return spent;
}

/** `goals`: each long-term goal's current target, which wins over a month's possibly older cell. */
export function summarizeCategories(
	cats: Category[],
	cells: Cells,
	goals: Map<string, number> = new Map(),
) {
	const overspentCategories: OverviewCategoryRow[] = [];
	const underfundedGoals: OverviewCategoryRow[] = [];
	const longGoals: LongGoalRow[] = [];
	let fullyFundedGoalCount = 0;
	let totalGoalCount = 0;

	for (const cat of cats) {
		const leftover = cells.get(`leftover-${cat.id}`) ?? 0;
		const budgeted = cells.get(`budget-${cat.id}`) ?? 0;
		const longTarget = goals.get(cat.id);
		const goal = longTarget ?? cells.get(`goal-${cat.id}`) ?? 0;
		const row = { id: cat.id, name: cat.name, groupName: cat.group_name };

		// Rolling over is a choice, and Actual's own overspent total leaves these out too.
		if (leftover < 0 && cells.get(`carryover-${cat.id}`) !== 1) {
			overspentCategories.push({ ...row, leftover });
		}

		// A template is met by this month's budget: a carried balance doesn't fund next month's rent.
		if (goal <= 0) {
			continue;
		}
		// A #goal is met over many months by the balance, so it isn't this month's to fund.
		if (longTarget !== undefined || cells.get(`long-goal-${cat.id}`) === 1) {
			longGoals.push({ ...row, balance: leftover, goal, monthly: budgeted, plan: null });
			continue;
		}
		totalGoalCount++;
		if (budgeted >= goal) {
			fullyFundedGoalCount++;
		} else {
			underfundedGoals.push({ ...row, leftover: budgeted, goal });
		}
	}

	overspentCategories.sort((a, b) => a.leftover - b.leftover);
	// Closest to done first; reached ones last.
	const share = (g: LongGoalRow) => (g.balance >= g.goal ? -1 : g.balance / g.goal);
	longGoals.sort((a, b) => share(b) - share(a));
	underfundedGoals.sort((a, b) => a.leftover - (a.goal ?? 0) - (b.leftover - (b.goal ?? 0)));

	return {
		totalSpent: spentIn(cats, cells),
		overspentCategories,
		underfundedGoals,
		longGoals,
		fullyFundedGoalCount,
		totalGoalCount,
	};
}

/**
 * This month's budget and spending meant for spending: long-term goals are savings, held rather
 * than spent. `flex` also leaves out fixed bills, paid in one go (rent on the 1st), which would make
 * any month look fast against an even pace; a category covering a schedule counts as a bill.
 */
export function spendingSplit(
	cats: Category[],
	cells: Cells,
	templates: Map<string, TemplateEntry[]>,
): { spendBudgeted: number; spendSpent: number; flexBudgeted: number; flexSpent: number } {
	const out = { spendBudgeted: 0, spendSpent: 0, flexBudgeted: 0, flexSpent: 0 };
	for (const cat of cats) {
		if (cat.is_income || cells.get(`long-goal-${cat.id}`) === 1) {
			continue;
		}
		const budgeted = cells.get(`budget-${cat.id}`) ?? 0;
		const spent = Math.max(0, -(cells.get(`sum-amount-${cat.id}`) ?? 0));
		out.spendBudgeted += budgeted;
		out.spendSpent += spent;
		if (!templates.get(cat.id)?.some((t) => t.kind === "schedule")) {
			out.flexBudgeted += budgeted;
			out.flexSpent += spent;
		}
	}
	return out;
}

/** Whether the month is still running, so its result is only so far. */
export const isRunning = (key: string): boolean => key === currentMonth();

/** Budgeted less spent: positive is money left, negative is spending over the budget. */
export const trendGap = (t: MonthTrend): number => t.budgeted - t.spent;

const monthsBetween = (from: string, to: string): number => {
	const a = parseMonth(from);
	const b = parseMonth(to);
	return (b.year - a.year) * 12 + (b.month - a.month);
};

/**
 * The pace each long-term goal's own templates set: a dated "save by" spreads what's left before
 * this month over the months to its deadline; a monthly amount is the pace as written.
 */
export function withGoalPlans(
	goals: LongGoalRow[],
	templates: Map<string, TemplateEntry[]>,
	monthKey: string,
): LongGoalRow[] {
	return goals.map((g) => {
		let perMonth = 0;
		let deadline: string | null = null;
		for (const t of templates.get(g.id) ?? []) {
			const d = t.engineTemplate as GoalDefEntry | undefined;
			if (d?.type === "by") {
				const months = Math.max(1, monthsBetween(monthKey, d.month) + 1);
				const before = g.balance - g.monthly;
				perMonth = Math.ceil(Math.max(0, amountToCents(d.amount) - before) / months);
				deadline = d.month;
				break;
			}
			if (d?.type === "simple" && d.monthly != null) {
				perMonth += amountToCents(d.monthly);
			} else if (d?.type === "periodic" && d.period.period === "month" && d.period.amount === 1) {
				perMonth += amountToCents(d.amount);
			}
		}
		return { ...g, plan: perMonth > 0 ? { perMonth, deadline } : null };
	});
}

/** The average assigned in months that had anything assigned. */
function typicalMonth(trend: MonthTrend[]): number {
	const assigned = trend.filter((t) => t.budgeted > 0);
	return assigned.reduce((sum, t) => sum + t.budgeted, 0) / (assigned.length || 1);
}

type CoverageInputs = Pick<
	OverviewData,
	| "bufferedSelected"
	| "toBudget"
	| "hasTemplates"
	| "templateRemaining"
	| "nextMonthBudgeted"
	| "nextMonthGoalTotal"
	| "nextMonthGoalTarget"
	| "nextMonthUntemplated"
	| "trend"
>;

/** Money held for next month: what's set aside, plus To Budget once this month's templates are funded. */
export function heldForNextMonth(d: CoverageInputs): number {
	const pending = d.hasTemplates ? Math.max(0, d.templateRemaining ?? 0) : 0;
	return d.bufferedSelected + Math.max(0, d.toBudget - pending);
}

/** Envelope budgets with templates plan next month by them; the rest by recent spending. */
export function usesGoalTemplates(d: Pick<OverviewData, "hasTemplates" | "budgetType">): boolean {
	return d.hasTemplates && d.budgetType === "envelope";
}

/** What each category usually spends, from the months given: the last three, or fewer. */
export function usualSpending(ids: string[], pastCells: Cells[]): { id: string; usual: number }[] {
	const recent = pastCells.slice(-3);
	return ids
		.map((id) => ({
			id,
			usual: Math.round(
				recent.reduce((sum, c) => sum + Math.max(0, -(c.get(`sum-amount-${id}`) ?? 0)), 0) /
					(recent.length || 1),
			),
		}))
		.filter((c) => c.usual > 0);
}

/** What those categories usually spend beyond what a month has already assigned them. */
export function usualGap(usual: { id: string; usual: number }[], cells: Cells): number {
	return usual.reduce(
		(sum, c) => sum + Math.max(0, c.usual - (cells.get(`budget-${c.id}`) ?? 0)),
		0,
	);
}

/**
 * Next month's need for new money: what's assigned there (net, so moves between categories cancel
 * out), what its templates still need, and what categories without templates usually spend beyond
 * what they're assigned. 0 when that's all funded, which is covered; null when it can't be worked out.
 */
export function nextMonthGoalNeed(d: CoverageInputs): number | null {
	if (d.nextMonthGoalTotal === null) {
		return null;
	}
	const need = d.nextMonthBudgeted + d.nextMonthGoalTotal + (d.nextMonthUntemplated ?? 0);
	if (need > 0 || (d.nextMonthGoalTarget ?? 0) > 0) {
		return need;
	}
	const typical = typicalMonth(d.trend);
	return typical > 0 ? typical : null;
}

/** A transaction Actual posted for, or linked to, a schedule. */
export interface SchedulePayment {
	id: string;
	date: string;
	amount: number;
	schedule: string;
	scheduleName: string | null;
}

/**
 * The latest few of this month's paid and all missed schedules, then the next 30 days', so the
 * timeline shows where today falls. `overdue` lists every missed one, shown or not.
 */
export function scheduleTimeline(
	schedules: Schedule[],
	payments: SchedulePayment[],
	today = new Date(),
): { rows: OverviewSchedule[]; overdue: OverviewSchedule[] } {
	const from = isoDate(today);
	const until = isoDate(
		new Date(today.getFullYear(), today.getMonth(), today.getDate() + SCHEDULE_DAYS),
	);
	const entry = (s: Schedule, status: "missed" | "due"): OverviewSchedule => ({
		id: s.id,
		name: s.name ?? "Unnamed",
		date: s.next_date!,
		status,
		amount: scheduleAmount(s._amount),
		label: scheduleAmountText(s._amount, s._amountOp, { sign: true, unsigned: true }),
	});
	const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
	const paid = payments
		.filter((p) => p.date <= from)
		.map((p): OverviewSchedule => ({
			id: `paid-${p.id}`,
			name: p.scheduleName ?? "Unnamed",
			date: p.date,
			status: "paid",
			amount: p.amount,
			label: scheduleAmountText(p.amount, "is", { sign: true, unsigned: true }),
		}))
		.sort(byDate);
	// Actual counts a payment from 2 days before the due date as paying it, and advances next_date later.
	const isPaid = (s: Schedule) => {
		const [y, m, d] = s.next_date!.split("-").map(Number);
		const start = isoDate(new Date(y, m - 1, d - 2));
		return payments.some((p) => p.schedule === s.id && p.date >= start);
	};
	const missed = schedules
		.filter((s) => s.next_date && s.next_date < from && !isPaid(s))
		.map((s) => entry(s, "missed"))
		.sort(byDate);
	const due = schedules
		.filter((s) => s.next_date && s.next_date >= from && s.next_date <= until)
		.map((s) => entry(s, "due"))
		.sort(byDate);
	const past = [...paid, ...missed].sort(byDate).slice(-MAX_PAST);
	return { rows: [...past, ...due].slice(0, MAX_SCHEDULES), overdue: missed };
}

/** One entry per month in `months`, read from the matching cells. */
export function buildTrend(
	months: string[],
	monthCells: Cells[],
	cats: Category[],
	tracking = false,
): MonthTrend[] {
	return months.map((monthKey, i) => ({
		monthKey,
		budgeted: Math.abs(monthCells[i].get("total-budgeted") ?? 0),
		toBudget: monthCells[i].get("to-budget") ?? 0,
		spent: tracking
			? Math.abs(monthCells[i].get("total-spent") ?? 0)
			: spentIn(cats, monthCells[i]),
		income: monthCells[i].get("total-income") ?? 0,
	}));
}

/** This month's income by category, against the last three earlier months that had any. */
export function summarizeIncome(
	cats: Category[],
	cells: Cells,
	trend: MonthTrend[],
): OverviewIncome {
	const earlier = trend
		.slice(0, -1)
		.filter((t) => t.income > 0)
		.slice(-3);
	return {
		received: cells.get("total-income") ?? 0,
		usual: earlier.length ? earlier.reduce((sum, t) => sum + t.income, 0) / earlier.length : null,
		usualMonths: earlier.length,
		categories: cats
			.filter((c) => c.is_income)
			.map((c) => ({ id: c.id, name: c.name, amount: cells.get(`sum-amount-${c.id}`) ?? 0 }))
			.filter((c) => c.amount !== 0),
	};
}

/** The last three months with spending among the five before this one; `fallback` if none. */
export function recentAverageSpending(trend: MonthTrend[], fallback: number): number {
	const recent = trend
		.slice(0, -1)
		.filter((t) => t.spent > 0)
		.slice(-3);
	return recent.length ? recent.reduce((sum, t) => sum + t.spent, 0) / recent.length : fallback;
}

interface MoveRow {
	key: string;
	from: string;
	to: string;
	fromId: string | null;
	toId: string | null;
	amount: number;
	/** How many moves between the two it stands for. */
	count: number;
}

interface MoveDay {
	key: string;
	day: string;
	/** Set when every row moved money out of this one category; its rows then name only `to`. */
	from?: string;
	fromId?: string | null;
	rows: MoveRow[];
}

/**
 * The month's moves by the day they were made, newest first, with repeat moves between the same
 * two categories that day added up into one row. A day's moves out of one category share a heading.
 */
export function groupMoves(moves: BudgetMove[]): MoveDay[] {
	const days = new Map<string, Map<string, MoveRow>>();
	for (const move of moves) {
		let rows = days.get(move.day);
		if (!rows) {
			rows = new Map();
			days.set(move.day, rows);
		}
		const key = `${move.from}\u0000${move.to}`;
		const row = rows.get(key) ?? {
			key,
			from: move.from,
			to: move.to,
			fromId: move.fromId,
			toId: move.toId,
			amount: 0,
			count: 0,
		};
		row.amount += move.amount;
		row.count += 1;
		// Re-added so the day's rows run by their latest move.
		rows.delete(key);
		rows.set(key, row);
	}
	return [...days].reverse().flatMap(([day, byPair]) => {
		const rows = [...byPair.values()].reverse();
		const bySource = new Map<string, MoveRow[]>();
		for (const row of rows) {
			bySource.set(row.from, [...(bySource.get(row.from) ?? []), row]);
		}
		const groups: MoveDay[] = [];
		const loose: MoveRow[] = [];
		for (const [from, sourced] of bySource) {
			if (sourced.length > 1) {
				groups.push({
					key: `${day}\u0000${from}`,
					day,
					from,
					fromId: sourced[0].fromId,
					rows: sourced,
				});
			} else {
				loose.push(...sourced);
			}
		}
		if (loose.length) {
			groups.push({ key: day, day, rows: loose });
		}
		return groups;
	});
}

/** How Actual's notes name To Budget, whose covers and returns are budgeting, not reassigning. */
export const TO_BUDGET = "To Budget";

export const touchesToBudget = (m: BudgetMove) =>
	(m.fromId === null && m.from === TO_BUDGET) || (m.toId === null && m.to === TO_BUDGET);

interface MoveNet {
	key: string;
	name: string;
	id: string | null;
	/** What it got less what it gave. */
	net: number;
	/** How many moves put money into it. */
	topUps: number;
}

/** Each category's net change from the month's moves, most gained first; even ones left out. */
export function netMoves(moves: BudgetMove[]): MoveNet[] {
	const byKey = new Map<string, MoveNet>();
	const entry = (name: string, id: string | null) => {
		const key = id ?? name;
		let row = byKey.get(key);
		if (!row) {
			row = { key, name, id, net: 0, topUps: 0 };
			byKey.set(key, row);
		}
		return row;
	};
	for (const move of moves) {
		entry(move.from, move.fromId).net -= move.amount;
		const to = entry(move.to, move.toId);
		to.net += move.amount;
		to.topUps += 1;
	}
	return [...byKey.values()].filter((r) => r.net !== 0).sort((a, b) => b.net - a.net);
}

interface RunwayMonth {
	key: string;
	/** How much of the month's need the held money still covers, 0 to 1. */
	fill: number;
}

interface Runway {
	/** From next month on, at least `shown` long, each month against its own need. */
	months: RunwayMonth[];
	/** Index of the last fully covered month; -1 when next month isn't. */
	lastCovered: number;
}

/**
 * Spends what's held month by month from `monthKey`, each against its own need. A need of 0 is a
 * month already funded: covered, and nothing is spent on it.
 */
export function runway(monthKey: string, held: number, needs: number[], shown = 6): Runway | null {
	if (!needs.length) {
		return null;
	}
	const months: RunwayMonth[] = [];
	let left = Math.max(0, held);
	for (const [i, n] of needs.entries()) {
		months.push({ key: addMonths(monthKey, i), fill: n > 0 ? Math.min(1, left / n) : 1 });
		left = Math.max(0, left - n);
	}
	while (months.length < shown) {
		months.push({ key: addMonths(monthKey, months.length), fill: 0 });
	}
	return { months, lastCovered: months.findLastIndex((m) => m.fill >= 1) };
}
