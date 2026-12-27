import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule } from "node:vm";

const source = await readFile(
	new URL("../src/features/workflows/rich-formula-cards/parse.ts", import.meta.url),
	"utf8",
);
const module = new SourceTextModule(stripTypeScriptTypes(source));
await module.link(() => {
	throw new Error("parse.ts should have no imports");
});
await module.evaluate();
const { parseCard, amountOf, meterTone, noteParts, isAmount } = module.namespace;

test("leaves plain and loosely multiline results to Actual", () => {
	assert.equal(parseCard("$596.80"), null);
	assert.equal(parseCard("9.36%\n$4,164.75 of $44,500"), null);
	assert.equal(parseCard("value: 9.36%\nsomething else"), null);
	assert.equal(parseCard("value: 1\nmeter: nope | 0.1"), null);
});

test("reads every key", () => {
	const card = parseCard(
		[
			"icon: flame",
			"value: $596.80 | / day",
			"note: On pace for **$18,500.72** this month",
			"badge: warn ▲ Over pace",
			"bar: 0.13 | Day 4 | 31",
		].join("\n"),
	);
	assert.equal(card.icon, "flame");
	assert.deepEqual(card.value, { tone: null, text: "$596.80", suffix: "/ day" });
	assert.deepEqual(card.badge, { tone: "warn", text: "▲ Over pace" });
	assert.deepEqual(card.indicators[0], {
		kind: "bar",
		tone: null,
		fraction: 0.13,
		labels: [
			{ text: "Day 4", at: null },
			{ text: "31", at: null },
		],
	});
});

test("only a known tone word is a tone", () => {
	assert.deepEqual(parseCard("badge: Quiet month").badge, { tone: null, text: "Quiet month" });
	assert.deepEqual(parseCard("value: good 9.36%").value, {
		tone: "good",
		text: "9.36%",
		suffix: "",
	});
});

test("bar labels with a position get ticks", () => {
	const [bar] = parseCard("value: 20.2%\nbar: 0.2016 | $250k@0.25 | $500k@0.5 | $1M").indicators;
	assert.deepEqual(bar.labels, [
		{ text: "$250k", at: 0.25 },
		{ text: "$500k", at: 0.5 },
		{ text: "$1M", at: null },
	]);
});

test("meter bands follow the threshold order", () => {
	const lower = parseCard("meter: 0.0936 | 0.1 | 0.3").indicators[0];
	assert.equal(lower.lowerIsBetter, true);
	assert.equal(meterTone(lower), "good");
	assert.equal(meterTone({ ...lower, fraction: 0.2 }), "warn");
	assert.equal(meterTone({ ...lower, fraction: 0.5 }), "bad");
	const higher = parseCard("meter: 0.25 | 0.3 | 0.1").indicators[0];
	assert.equal(higher.lowerIsBetter, false);
	assert.deepEqual(higher.thresholds, [0.1, 0.3]);
	assert.equal(meterTone(higher), "warn");
	assert.equal(meterTone({ ...higher, fraction: 0.4 }), "good");
	const split = parseCard("meter: 0.2 0.3 0.3").indicators[0];
	assert.equal(meterTone(split), "bad");
	assert.equal(meterTone({ ...split, fraction: 0.3 }), "good");
});

test("dots and splits", () => {
	assert.deepEqual(parseCard("dots: 1 | 10").indicators[0], {
		kind: "dots",
		tone: null,
		filled: 1,
		total: 10,
	});
	assert.equal(parseCard("dots: 1 | 400"), null);
	const [split] = parseCard("split: Needs $2,380.28 | Wants $6.91").indicators;
	assert.deepEqual(
		split.parts.map((p) => [p.label, p.amount, p.value]),
		[
			["Needs", "$2,380.28", 2380.28],
			["Wants", "$6.91", 6.91],
		],
	);
});

test("amounts in any grouping style", () => {
	assert.equal(amountOf("$2,380.28"), 2380.28);
	assert.equal(amountOf("2.380,28 €"), 2380.28);
	assert.equal(amountOf("1 234"), 1234);
	assert.equal(amountOf("$1,250"), 1250);
	assert.equal(amountOf("1,5"), 1.5);
	assert.equal(amountOf("-$12.50"), -12.5);
	assert.ok(Number.isNaN(amountOf("none")));
});

test("notes stress the marked or first amount, and mark every amount", () => {
	const view = (note) =>
		noteParts(note).map((p) => `${p.strong ? "*" : ""}${p.amount ? "$" : ""}${p.text}`);
	assert.deepEqual(view("$4,164.75 of $44,500 limit"), [
		"*$$4,164.75",
		" of ",
		"$$44,500",
		" limit",
	]);
	assert.deepEqual(view("On pace for $18,500.72 this month"), [
		"On pace for ",
		"*$$18,500.72",
		" this month",
	]);
	assert.deepEqual(view("Spent **$6.91** on 1 burrito"), ["Spent ", "*$$6.91", " on 1 burrito"]);
	assert.deepEqual(view("Day 4 of 31"), ["Day ", "*4", " of 31"]);
	assert.deepEqual(view("Nothing yet"), ["Nothing yet"]);
});

test("amounts are money, not counts or percents", () => {
	for (const text of ["$44,500", "€12", "1,234.56", "2.380,28", "$250k"]) {
		assert.equal(isAmount(text), true, text);
	}
	for (const text of ["4", "31", "9.36%", "Day"]) {
		assert.equal(isAmount(text), false, text);
	}
});

test("number lists take spaces as well as pipes", () => {
	const card = parseCard(
		"value: 9.36%\nnote: $4,164.75 of $44,500 limit\nbadge: Excellent\nmeter: 0.09358988764044944 0.1 0.3",
	);
	assert.deepEqual(card.indicators[0].thresholds, [0.1, 0.3]);
	assert.equal(parseCard("dots: 3 10").indicators[0].total, 10);
	assert.deepEqual(parseCard("bar: 0.13 Day 4 | 31").indicators[0].labels, [
		{ text: "Day 4", at: null },
		{ text: "31", at: null },
	]);
	assert.equal(parseCard("bar: 0.5").indicators[0].labels.length, 0);
});
