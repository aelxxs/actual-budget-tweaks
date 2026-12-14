import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule, SyntheticModule } from "node:vm";

async function loadSource(path) {
	const source = await readFile(new URL(path, import.meta.url), "utf8");
	return new SourceTextModule(stripTypeScriptTypes(source));
}

test("month moves read legacy and localized amounts from the same notes", async () => {
	const moveNote = (amounts) =>
		amounts
			.map((amount) => "- Reassigned " + amount + " from Bills → Travel on December 14")
			.join("\n");
	let note = moveNote([
		"31.51",
		"2,000.00",
		"31,51",
		"2.000,00",
		"2\u202f000,00",
		"1\u2019234.56",
		"1,23,456.78",
		"-31,51",
	]);
	const bridge = new SyntheticModule(["query", "onSyncedPref"], function () {
		this.setExport("query", async (table) => (table === "notes" ? [{ note }] : []));
		this.setExport("onSyncedPref", () => {});
	});
	const numberPrefs = { format: "dot-comma", scale: 100 };
	const prefs = new SyntheticModule(["numberPrefs"], function () {
		this.setExport("numberPrefs", numberPrefs);
	});
	const currency = await loadSource("../src/lib/format/currency.ts");
	const budgetMoves = await loadSource("../src/lib/actual/budget-moves.ts");
	await budgetMoves.link((name) => {
		switch (name) {
			case "./actual-api":
			case "@lib/actual/actual-api":
				return bridge;
			case "@lib/format/currency":
				return currency;
			case "./number-format.svelte":
				return prefs;
			default:
				throw new Error("Unexpected import: " + name);
		}
	});
	await budgetMoves.evaluate();

	for (const format of [
		"dot-comma",
		"space-comma",
		"comma-dot",
		"apostrophe-dot",
		"comma-dot-in",
	]) {
		numberPrefs.format = format;
		const moves = await budgetMoves.namespace.loadMonthMoves("2026-12");
		assert.deepEqual(
			moves.map(({ amount }) => amount),
			[3151, 200000, 3151, 200000, 200000, 123456, 12345678],
			format,
		);
	}

	numberPrefs.scale = 1;
	note = moveNote(["2,000", "2.000", "2\u202f000", "1'234", "1,23,456", "-2.000"]);
	const wholeUnits = await budgetMoves.namespace.loadMonthMoves("2026-12");
	assert.deepEqual(
		wholeUnits.map(({ amount }) => amount),
		[2000, 2000, 2000, 1234, 123456],
	);
});
