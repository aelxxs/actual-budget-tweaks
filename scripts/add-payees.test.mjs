import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule } from "node:vm";

const source = await readFile(
	new URL("../src/features/workflows/add-payees/names.ts", import.meta.url),
	"utf8",
);
const module = new SourceTextModule(stripTypeScriptTypes(source));
await module.link(() => {
	throw new Error("names.ts should have no imports");
});
await module.evaluate();
const { newPayeeNames } = module.namespace;

test("one payee per line, trimmed, blank lines left out", () => {
	assert.deepEqual(newPayeeNames("  Bakery \n\nGarage\n", []), {
		add: ["Bakery", "Garage"],
		skipped: 0,
	});
});

test("names already listed or typed twice are skipped, ignoring case", () => {
	assert.deepEqual(newPayeeNames("bakery\nGarage\ngarage\nPharmacy", ["Bakery"]), {
		add: ["Garage", "Pharmacy"],
		skipped: 2,
	});
});
