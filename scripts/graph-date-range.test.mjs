import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule, SyntheticModule } from "node:vm";

async function loadModule(path) {
	const source = await readFile(new URL(path, import.meta.url), "utf8");
	return new SourceTextModule(stripTypeScriptTypes(source));
}

const filters = [];
const actualApi = new SyntheticModule(["query"], function () {
	this.setExport("query", async (table, { filter }) => {
		if (table === "transactions") {
			filters.push(filter);
		}
		return [];
	});
});
const graph = await loadModule("../src/features/workflows/graph-view/data.ts");
const imports = {
	"@lib/actual/actual-api": actualApi,
	"@lib/format/months": await loadModule("../src/lib/format/months.ts"),
	"@lib/payee-stats": await loadModule("../src/lib/payee-stats.ts"),
};
await graph.link((specifier) => {
	assert.ok(imports[specifier], "Unexpected graph import: " + specifier);
	return imports[specifier];
});
await graph.evaluate();

for (const [zone, instant, start, historyStart] of [
	["Europe/Istanbul", "2026-12-14T21:30:00Z", "2026-11-15", "2025-11-15"],
	["America/Los_Angeles", "2026-12-15T04:30:00Z", "2026-11-14", "2025-11-14"],
]) {
	test("Graph View uses the local calendar day in " + zone, async (t) => {
		const previousZone = process.env.TZ;
		t.after(() => {
			if (previousZone === undefined) {
				delete process.env.TZ;
			} else {
				process.env.TZ = previousZone;
			}
		});
		process.env.TZ = zone;
		t.mock.timers.enable({ apis: ["Date"], now: new Date(instant) });
		filters.length = 0;

		await graph.namespace.loadGraphData(30);

		assert.equal(filters.length, 3);
		assert.equal(filters[0].$and[0].date.$gte, start);
		assert.equal(filters[1].$and[0].date.$gte, start);
		assert.equal(filters[2].$and[0].date.$gte, historyStart);
		assert.equal(filters[2].$and[1].date.$lt, start);
	});
}
