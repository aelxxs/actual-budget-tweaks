import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule } from "node:vm";

const srcRoot = new URL("../src/", import.meta.url);
const entry = new URL("features/workflows/template-plan/overview.ts", srcRoot);

function resolve(name, referrer) {
	if (name.startsWith("@lib/") || name.startsWith("@features/")) {
		return new URL(`${name.replace(/^@(lib|features)\//, "$1/")}.ts`, srcRoot);
	}
	return new URL(`${name}.ts`, new URL(referrer.identifier));
}

const cache = new Map();
async function load(url) {
	if (!cache.has(url.href)) {
		const source = await readFile(url, "utf8");
		cache.set(
			url.href,
			new SourceTextModule(stripTypeScriptTypes(source), { identifier: url.href }),
		);
	}
	return cache.get(url.href);
}

// Number formatting keeps its prefs in Svelte runes, which only the compiler defines.
globalThis.$state = (value) => value;

const module = await load(entry);
await module.link((name, referrer) => load(resolve(name, referrer)));
await module.evaluate();
const { scheduleTimeline } = module.namespace;

const today = new Date(2026, 11, 20);
const schedule = (id, next_date, amount = -1000) => ({
	id,
	name: id,
	next_date,
	_amount: amount,
	_amountOp: "is",
});
const payment = (id, date, amount = -1000) => ({
	id,
	date,
	amount,
	schedule: `s-${id}`,
	scheduleName: id,
});

test("paid and missed come before what's due, each in date order", () => {
	const { rows } = scheduleTimeline(
		[
			schedule("rent", "2026-12-28"),
			schedule("gym", "2026-12-05"),
			schedule("fiber", "2026-12-22"),
		],
		[payment("phone", "2026-12-10"), payment("water", "2026-12-02")],
		today,
	);
	assert.deepEqual(
		rows.map((r) => [r.name, r.status]),
		[
			["water", "paid"],
			["gym", "missed"],
			["phone", "paid"],
			["fiber", "due"],
			["rent", "due"],
		],
	);
});

test("only the latest rows before today are kept, leaving room for what's due", () => {
	const missed = ["01", "03", "05", "07", "09", "11"].map((d) => schedule(d, `2026-12-${d}`));
	const { rows, overdue } = scheduleTimeline(
		[...missed, schedule("rent", "2026-12-28")],
		[payment("water", "2026-12-12")],
		today,
	);
	assert.deepEqual(
		rows.map((r) => r.name),
		["05", "07", "09", "11", "water", "rent"],
	);
	assert.equal(overdue.length, 6);
});

test("schedules past the 30-day window stay out", () => {
	const { rows } = scheduleTimeline([schedule("tax", "2027-02-15")], [], today);
	assert.deepEqual(rows, []);
});

test("a schedule paid on or just before its due date isn't overdue", () => {
	const { overdue } = scheduleTimeline(
		[schedule("s-host", "2026-12-10"), schedule("s-gym", "2026-12-10")],
		[payment("host", "2026-12-12"), payment("gym", "2026-12-05")],
		today,
	);
	assert.deepEqual(
		overdue.map((r) => r.id),
		["s-gym"],
	);
});
