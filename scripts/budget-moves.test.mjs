import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule, SyntheticModule } from "node:vm";

async function loadSource(path) {
	const source = await readFile(new URL(path, import.meta.url), "utf8");
	return new SourceTextModule(stripTypeScriptTypes(source));
}

test("month moves read Actual's note amounts in every display format", async () => {
	const note = [
		"- Reassigned 31.51 from Bills → Travel on December 14",
		"- Reassigned 2,000.00 from Bills → Travel on December 14",
		"- Reassigned -31.51 from Bills → Travel on December 14",
	].join("\n");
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

	for (const format of ["dot-comma", "space-comma", "comma-dot"]) {
		numberPrefs.format = format;
		const moves = await budgetMoves.namespace.loadMonthMoves("2026-12");
		assert.deepEqual(
			moves.map(({ amount }) => amount),
			[3151, 200000],
			format,
		);
	}
});
