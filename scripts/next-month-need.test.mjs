import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule, SyntheticModule } from "node:vm";

const srcRoot = new URL("../src/", import.meta.url);

function resolve(name, referrer) {
	if (name.startsWith("@lib/") || name.startsWith("@features/")) {
		return new URL(`${name.replace(/^@(lib|features)\//, "$1/")}.ts`, srcRoot);
	}
	return new URL(`${name}.ts`, new URL(referrer.identifier));
}

// overview.ts with the currency helpers stubbed, as they reach for Actual's bridge.
async function loadOverview() {
	const mocks = {
		"@lib/format/currency": { amountToCents: (n) => Math.round(n * 100), fmtMoney: String },
	};
	async function load(name, referrer) {
		if (mocks[name]) {
			return new SyntheticModule(Object.keys(mocks[name]), function () {
				for (const [key, value] of Object.entries(mocks[name])) {
					this.setExport(key, value);
				}
			});
		}
		const url = resolve(name, referrer);
		const module = new SourceTextModule(stripTypeScriptTypes(await readFile(url, "utf8")), {
			identifier: url.href,
		});
		await module.link(load);
		return module;
	}
	const module = await load("@features/workflows/template-plan/overview");
	await module.evaluate();
	return module.namespace;
}

const { nextMonthGoalNeed, runway, usualGap, usualSpending } = await loadOverview();

// Six months that each assigned 500, the history the fallback reads.
const trend = Array.from({ length: 6 }, (_, i) => ({ key: `2026-0${i + 1}`, budgeted: 50000 }));
const month = (over) => ({
	bufferedSelected: 0,
	toBudget: 0,
	hasTemplates: true,
	templateRemaining: 0,
	nextMonthBudgeted: 0,
	nextMonthGoalTotal: 0,
	nextMonthGoalTarget: 0,
	trend,
	...over,
});

test("templates funded by a move within next month need nothing more (#61)", () => {
	const need = nextMonthGoalNeed(month({ nextMonthGoalTarget: 10000 }));
	assert.equal(need, 0);
	assert.equal(runway("2026-12", 0, [need]).lastCovered, 0);
});

test("templates asking nothing of next month fall back to recent months", () => {
	assert.equal(nextMonthGoalNeed(month()), 50000);
});

test("no plan and no history is no answer, not a funded month", () => {
	assert.equal(nextMonthGoalNeed(month({ trend: [] })), null);
});

test("next month's need is what's assigned there plus what its templates still need", () => {
	const need = nextMonthGoalNeed(
		month({ nextMonthBudgeted: 1823590, nextMonthGoalTotal: 239466, nextMonthGoalTarget: 460000 }),
	);
	assert.equal(need, 2063056);
	assert.equal(runway("2026-12", 1823590, [need]).lastCovered, -1);
});

test("an unpreviewable month stays unknown", () => {
	assert.equal(nextMonthGoalNeed(month({ nextMonthGoalTotal: null })), null);
});

test("a funded month in the middle of the runway counts as covered", () => {
	const { months, lastCovered } = runway("2026-12", 1000, [1000, 0, 500], 3);
	assert.deepEqual(
		months.map((m) => m.fill),
		[1, 1, 0],
	);
	assert.equal(lastCovered, 1);
});

test("categories without templates add what they usually spend beyond what's assigned (#61)", () => {
	assert.equal(
		nextMonthGoalNeed(month({ nextMonthGoalTarget: 10000, nextMonthUntemplated: 3000 })),
		3000,
	);
	assert.equal(nextMonthGoalNeed(month({ nextMonthUntemplated: 3000 })), 3000);
});

test("usual spending averages the last three months and skips categories that spend nothing", () => {
	const cells = (spent) =>
		new Map([
			["sum-amount-food", -spent],
			["sum-amount-gift", 0],
		]);
	const usual = usualSpending(
		["food", "gift"],
		[cells(9000), cells(3000), cells(6000), cells(9000)],
	);
	assert.deepEqual(usual, [{ id: "food", usual: 6000 }]);
	assert.equal(usualGap(usual, new Map([["budget-food", 4000]])), 2000);
	assert.equal(usualGap(usual, new Map([["budget-food", 8000]])), 0);
});
