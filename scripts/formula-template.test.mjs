import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule } from "node:vm";

const source = await readFile(
	new URL("../src/features/workflows/rich-formula-cards/template.ts", import.meta.url),
	"utf8",
);
const module = new SourceTextModule(stripTypeScriptTypes(source));
await module.link(() => {
	throw new Error("template.ts should have no imports");
});
await module.evaluate();
const { compileTemplate, decompileFormula } = module.namespace;

const compile = (template) => compileTemplate(template).formula;

test("lines and formulas join into one text formula", () => {
	assert.equal(
		compile('value: {QUERY("spend")}\nnote: all of last month'),
		'="value: " & QUERY("spend") & CHAR(10) & "note: all of last month"',
	);
	assert.equal(compile(""), '=""');
	assert.equal(compile('badge: say "hi"'), '="badge: say ""hi"""');
});

test("formats wrap the formula", () => {
	assert.equal(compile('{QUERY("a") | money}'), '=FORMATCURRENCY(QUERY("a"))');
	assert.equal(compile("{1 | number}"), "=FORMATNUMBER(1)");
	assert.equal(compile("{1 | number 2}"), "=FORMATNUMBER(1, 2)");
	assert.equal(compile("{0.5 | percent} saved"), '=FIXED((0.5) * 100, 0) & "%" & " saved"');
	assert.equal(compile("{0.5|percent 1}"), '=FIXED((0.5) * 100, 1) & "%"');
});

test("a comparison keeps its brackets", () => {
	assert.equal(compile('{IF(A > 1, "x", "y")}'), '=IF(A > 1, "x", "y")');
	assert.equal(compile("{1 > 2}"), "=(1 > 2)");
});

test("broken templates say why", () => {
	assert.match(compileTemplate("value: {1").error, /never closed/);
	assert.match(compileTemplate("value: 1}").error, /no \{/);
	assert.match(compileTemplate("value: {}").error, /empty/);
	assert.match(compileTemplate("value: {1 | dollars}").error, /Unknown format/);
	assert.equal(compileTemplate('value: {"}"}').error, null);
});

test("templates survive a round trip", () => {
	for (const template of [
		'icon: receipt\nvalue: {QUERY("spend") | money}\nbadge: {QUERY("spend") / QUERY("last") | percent} of last month\nnote: **{QUERY("last") | money}** all of last month',
		"value: {1 | number 2}\nbar: {0.4} | Day {DAY(TODAY())} | 31",
		"value: {1 > 2}",
		'value: {"{"} braces {"}"}',
		"meter: {0.09} 0.1 0.3",
		'note: say "hi"',
	]) {
		assert.equal(decompileFormula(compile(template)), template);
	}
});

test("hand-written formulas read as templates", () => {
	assert.equal(
		decompileFormula(
			'="value: " & TEXT(ABS(QUERY("cards")), "0.00") & CHAR(10) & "badge: Excellent"',
		),
		'value: {TEXT(ABS(QUERY("cards")), "0.00")}\nbadge: Excellent',
	);
	assert.equal(decompileFormula("=SUM(1, 2)"), "{SUM(1, 2)}");
	assert.equal(decompileFormula("plain text"), null);
});

const builderSource = await readFile(
	new URL("../src/features/workflows/rich-formula-cards/builder.ts", import.meta.url),
	"utf8",
);
const builder = new SourceTextModule(stripTypeScriptTypes(builderSource));
await builder.link(() => {
	throw new Error("builder.ts should have no imports");
});
await builder.evaluate();
const {
	readModel,
	writeModel,
	emptyModel,
	newModel,
	emptyBadge,
	emptyNote,
	emptyPart,
	derivedNames,
	normalize,
	usesOf,
	renameValue,
	repeats,
	extract,
	unreadable,
} = builder.namespace;

test("the builder reads and writes every part", () => {
	for (const template of [
		'icon: receipt\nvalue: good {QUERY("spend") | money} | / day\nbadge: warn {0.536 | percent} of last month\nnote: {QUERY("last") | money} all of last month',
		"note: **Bold** words",
		'value: {1 | number 2}\nbar: {QUERY("a") / 2} | Day {DAY(TODAY())} | $250k@0.25 | 31',
		'value: hello {1}\nmeter: {QUERY("u")} 0.1 0.3',
		"value: {0.5 | percent 1}\nmeter: 0.25 0.3",
		"meter: 0.25 0.3 0.3",
		"dots: good 3 {DAY(TODAY())}",
		'split: Needs {QUERY("needs") | money} | Wants {QUERY("wants") | money}',
		"bar: 0.5 | 31",
	]) {
		assert.equal(writeModel(readModel(template)), template);
	}
});

test("the builder reads value slots", () => {
	const model = readModel('value: {QUERY("a") | number 2}\nbar: 0.13 Day 4 | 31');
	assert.deepEqual(model.value.slot, { expr: 'QUERY("a")', format: "number", digits: "2" });
	assert.deepEqual(model.parts[0], {
		kind: "bar",
		tone: "",
		toneFormula: "",
		preset: "custom",
		endPreset: "custom",
		fill: "0.13",
		from: "",
		to: "",
		start: "Day 4",
		end: "31",
		ticks: [],
	});
	assert.deepEqual(readModel("value: +{1 | money}").value.slot, {
		expr: "+{1 | money}",
		format: "text",
		digits: "",
	});
});

test("a bolded leading formula in a note reads as the note's amount", () => {
	assert.deepEqual(readModel('note: **{QUERY("a") | money}** saved').notes[0], {
		preset: "custom",
		slot: { expr: 'QUERY("a")', format: "money", digits: "" },
		text: "saved",
	});
	assert.equal(readModel("note: **{1}** and **{2}**").notes[0].text, "**{1}** and **{2}**");
});

test("templates the builder can't hold read as null", () => {
	assert.equal(readModel("hello"), null);
	assert.equal(readModel("bar: 0.5 | a | b | c"), null);
	assert.equal(readModel("meter: nope 0.1"), null);
	assert.equal(readModel("split: only {1}"), null);
});

test("an empty form writes nothing and unfinished parts leave their line out", () => {
	assert.equal(writeModel(emptyModel()), "");
	const model = emptyModel();
	model.value.slot.expr = "1";
	model.parts.push({ kind: "meter", preset: "custom", measure: "0.2", from: "", to: "" });
	assert.equal(writeModel(model), "value: {1}");
});

test("named values stand in for their formulas, using the ones above them", () => {
	const model = emptyModel();
	model.values = [
		{ name: "saved", expr: 'QUERY("income") - QUERY("spend")' },
		{ name: "rate", expr: 'saved / QUERY("income")' },
	];
	model.value.slot = { expr: "rate", format: "percent", digits: "1" };
	model.notes.push({ slot: { expr: "saved", format: "money", digits: "" }, text: "saved" });
	assert.equal(
		writeModel(model),
		'value: {((QUERY("income") - QUERY("spend")) / QUERY("income")) | percent 1}\n' +
			'note: {(QUERY("income") - QUERY("spend")) | money} saved',
	);
	// Not inside strings, and not a function of the same name.
	model.values = [{ name: "a", expr: "2" }];
	model.value.slot = { expr: 'a + "a" + a(1)', format: "", digits: "" };
	model.notes = [];
	assert.equal(writeModel(model), 'value: {(2) + "a" + a(1)}');
});

test("ranges and thresholds in the card's units become fractions", () => {
	const model = emptyModel();
	model.parts.push({ kind: "meter", preset: "custom", measure: "rate", from: "0%", to: "100%" });
	model.status = { ...model.status, kind: "levels", better: "higher", warn: "20%", bad: "10%" };
	model.parts.push({
		kind: "bar",
		tone: "",
		toneFormula: "",
		preset: "custom",
		endPreset: "custom",
		fill: 'QUERY("spend")',
		from: "",
		to: "1,500",
		start: "",
		end: "",
		ticks: [{ text: "Half", at: "750" }],
	});
	model.values = [{ name: "rate", expr: "0.3" }];
	assert.equal(
		writeModel(model),
		'meter: {(0.3)} 0.2 0.1\nbar: {(QUERY("spend")) / 1500} | Half@0.5',
	);
});

test("a status badge names the level by the same thresholds the meter draws", () => {
	const model = emptyModel();
	model.value.slot.expr = "x";
	model.parts.push({ kind: "meter", preset: "value", measure: "", from: "", to: "" });
	model.status = {
		...model.status,
		kind: "levels",
		better: "higher",
		warn: "20%",
		bad: "10%",
		names: { ...model.status.names, good: "On target" },
	};
	model.badge = { mode: "status", text: "", tone: "", toneFormula: "" };
	assert.equal(
		writeModel(model),
		"value: {x}\n" +
			'badge: {IF((x) < 0.1, "bad Behind", IF((x) < 0.2, "warn Close", "good On target"))}\n' +
			"meter: {(x)} 0.2 0.1",
	);
	model.status.better = "lower";
	model.status.bad = "";
	assert.equal(
		writeModel(model).split("\n").slice(1).join("\n"),
		'badge: {IF((x) >= 0.2, "warn Close", "good On target")}\nmeter: {(x)} 0.2 1',
	);
});

test("an emergency fund card needs no formulas", () => {
	const model = newModel();
	model.value.source.accounts = ["Ally Savings"];
	model.target = { ...model.target, kind: "fixed", amount: "25,000" };
	model.status = {
		...model.status,
		kind: "target",
		names: { ...model.status.names, good: "Funded" },
	};
	model.badge = emptyBadge(model);
	model.notes.push(emptyNote(model));
	model.parts.push(emptyPart("bar", model));
	const status = '{IF((BALANCE_OF("Ally Savings")) >= (25000), "good", "neutral")}';
	assert.deepEqual(derivedNames(model), ["value", "target", "remaining", "progress", "status"]);
	assert.deepEqual(writeModel(model).split("\n"), [
		`value: ${status} {BALANCE_OF("Ally Savings") | money}`,
		`badge: ${status} {(IF((25000) = 0, 0, (BALANCE_OF("Ally Savings")) / (25000))) | percent} of goal`,
		`note: {IF((BALANCE_OF("Ally Savings")) >= (25000), "**Goal reached**", "**" & FORMATCURRENCY(MAX((25000) - (BALANCE_OF("Ally Savings")), 0)) & "** to go")}`,
		`bar: ${status} {(IF((25000) = 0, 0, (BALANCE_OF("Ally Savings")) / (25000)))} | {(25000) | money} goal`,
	]);
	// Without a target, the parts that need one leave their line out.
	model.target.kind = "none";
	assert.equal(writeModel(model), 'value: {BALANCE_OF("Ally Savings") | money}');
});

test("a query source totals or counts, and its categories' goal can be the target", () => {
	const model = newModel();
	model.value.source = { ...model.value.source, kind: "query", query: "food", count: true };
	model.value.slot.format = "number";
	model.value.tone = "";
	model.target = { kind: "goal", amount: "", query: "food", expr: "" };
	assert.equal(writeModel(model), 'value: {QUERY_COUNT("food") | number}');
	model.value.source.count = false;
	model.badge = { mode: "percent", text: "", tone: "", toneFormula: "" };
	assert.match(writeModel(model), /BUDGET_QUERY\("goal", QUERY_EXTRACT_CATEGORIES\("food"\)/);
});

test("modifiers, comparison and milestones need no formulas", () => {
	const model = newModel();
	model.value.source = { ...model.value.source, kind: "query", query: "interest" };
	model.value.modifier = { kind: "divide", divisor: "6" };
	model.value.slot = { expr: "", format: "number", digits: "0" };
	model.value.tone = "";
	model.value.suffix = "free lattes";
	assert.equal(
		writeModel(model),
		'value: {IF((6) = 0, 0, (QUERY("interest")) / (6)) | number 0} | free lattes',
	);
	model.value.modifier.kind = "perDay";
	assert.match(
		writeModel(model),
		/DAYS\(MIN\(TODAY\(\), EOMONTH\(DATE\(VALUE\(LEFT\(QUERY_EXTRACT_TIMEFRAME_END\("interest"\)/,
	);

	model.value.modifier.kind = "none";
	model.value.suffix = "";
	model.compare = { query: "last", prorate: false };
	model.badge = { mode: "previous", text: "", tone: "", toneFormula: "" };
	model.notes = [{ preset: "previous", slot: { expr: "", format: "", digits: "" }, text: "" }];
	assert.deepEqual(writeModel(model).split("\n").slice(1), [
		'badge: {IF((QUERY("last")) = 0, "", FIXED((QUERY("interest")) / (QUERY("last")) * 100, 0) & "% of last period")}',
		'note: {(QUERY("last")) | number 0} last period',
	]);
	model.compare.prorate = true;
	assert.match(writeModel(model), /\(QUERY\("last"\)\) \* \(DAY\(TODAY\(\)\) \/ DAY\(EOMONTH/);

	const road = newModel();
	road.value.source.accounts = ["Brokerage"];
	road.value.tone = "";
	road.badge = { mode: "next", text: "", tone: "", toneFormula: "" };
	road.parts.push({
		...emptyPart("bar", road),
		ticks: [
			{ text: "$500k", at: "500000" },
			{ text: "$250k", at: "250000" },
		],
	});
	assert.equal(
		writeModel(road).split("\n")[1],
		'badge: {IF((IF((BALANCE_OF("Brokerage")) < 250000, 250000, IF((BALANCE_OF("Brokerage")) < 500000, 500000, ""))) = "", "Every milestone reached", "Next: " & FORMATCURRENCY((IF((BALANCE_OF("Brokerage")) < 250000, 250000, IF((BALANCE_OF("Brokerage")) < 500000, 500000, "")))))}',
	);
});

test("a split's parts can be accounts, and the value their total or one part's share", () => {
	const model = newModel();
	model.value.tone = "";
	model.value.slot.format = "percent";
	const split = emptyPart("split", model);
	split.parts[0] = {
		...split.parts[0],
		label: "RSUs",
		source: { ...split.parts[0].source, accounts: ["RSU"] },
	};
	split.parts[1] = {
		...split.parts[1],
		label: "Rest",
		source: { ...split.parts[1].source, accounts: ["A", "B"] },
	};
	model.parts.push(split);
	model.value.source = { ...model.value.source, kind: "share", part: 0 };
	assert.deepEqual(writeModel(model).split("\n"), [
		'value: {IF(((BALANCE_OF("RSU")) + (BALANCE_OF("A") + BALANCE_OF("B"))) = 0, 0, (BALANCE_OF("RSU")) / ((BALANCE_OF("RSU")) + (BALANCE_OF("A") + BALANCE_OF("B")))) | percent}',
		'split: RSUs {BALANCE_OF("RSU") | money} | Rest {BALANCE_OF("A") + BALANCE_OF("B") | money}',
	]);
	model.value.source.kind = "split";
	model.value.slot.format = "money";
	assert.equal(
		writeModel(model).split("\n")[0],
		'value: {(BALANCE_OF("RSU")) + (BALANCE_OF("A") + BALANCE_OF("B")) | money}',
	);
});

test("a form saved before newer fields existed reads with their defaults", () => {
	const saved = emptyModel();
	delete saved.compare;
	delete saved.value.modifier;
	saved.value.source = { kind: "accounts", accounts: ["A"], query: "", count: false };
	saved.parts.push({
		kind: "split",
		parts: [{ label: "x", amount: { expr: "1", format: "", digits: "" } }],
	});
	const model = normalize(saved);
	assert.equal(model.compare.query, "");
	assert.equal(model.value.modifier.kind, "none");
	assert.equal(model.value.source.combine, "none");
	assert.equal(model.parts[0].parts[0].source.kind, "custom");
	assert.equal(writeModel(model), 'value: {BALANCE_OF("A")}');
});

test("named values work inside text braces", () => {
	const model = emptyModel();
	model.values = [{ name: "goal", expr: "25000" }];
	model.badge = { mode: "custom", text: "{goal | money} goal", tone: "", toneFormula: "" };
	assert.equal(writeModel(model), "badge: {(25000) | money} goal");
	// The card's own names aren't named values.
	model.values = [{ name: "value", expr: "1" }];
	model.badge.text = "{value}";
	assert.equal(writeModel(model), "badge: {value}");
});

test("a color can be a formula that gives a color word", () => {
	for (const template of [
		'value: {IF(1 > 2, "good", "bad")} {1 | money} | saved',
		'badge: {IF(a, "good ", "neutral ")} {0.5 | percent} of goal',
		'bar: {IF(a, "good", "")} 0.5 | goal',
		'dots: {IF(a, "warn", "good")} 3 31',
	]) {
		assert.equal(writeModel(readModel(template)), template);
	}
	const bar = readModel('bar: {IF(a, "good ", "")}{0.5} | goal').parts[0];
	assert.equal(bar.tone, "formula");
	assert.equal(bar.toneFormula, 'IF(a, "good ", "")');
	assert.equal(bar.fill, "0.5");
	// A leading formula without a color word is the value itself.
	assert.equal(readModel("value: {1} {2}").value.tone, "");
	const model = emptyModel();
	model.values = [{ name: "met", expr: "1 > 0" }];
	model.value = {
		...model.value,
		slot: { expr: "1", format: "", digits: "" },
		tone: "formula",
		toneFormula: 'IF(met, "good", "bad")',
	};
	assert.equal(writeModel(model), 'value: {IF((1 > 0), "good", "bad")} {1}');
});

test("a card the builder can't hold says which part", () => {
	assert.match(unreadable("{SUM(1, 2, 3)}"), /plain formula/);
	assert.match(unreadable("value: {1}\nhello there"), /Line 2, "hello there"/);
	assert.match(unreadable("bar: 0.5 | a | b | c"), /start and an end label/);
	assert.match(unreadable("meter: nope 0.1"), /meter needs/);
	assert.match(unreadable("split: only {1}"), /at least two parts/);
	assert.equal(unreadable("value: {1}"), null);
});

test("a repeated call or amount can be named once, and every use takes the name", () => {
	const model = emptyModel();
	model.value.slot.expr = 'BALANCE_OF("Emergency Fund")';
	model.badge = {
		mode: "custom",
		text: '{BALANCE_OF("Emergency Fund") / 25000 | percent} of goal',
		tone: "formula",
		toneFormula: 'IF(BALANCE_OF("Emergency Fund") >= 25000, "good", "neutral")',
	};
	model.notes.push({
		preset: "custom",
		slot: { expr: "25000 - 1", format: "", digits: "" },
		text: "",
	});
	// A string that only mentions it doesn't count.
	model.value.suffix = '{"BALANCE_OF(""Emergency Fund"")"}';
	assert.deepEqual(repeats(model), [
		{ expr: 'BALANCE_OF("Emergency Fund")', count: 3 },
		{ expr: "25000", count: 3 },
	]);
	assert.equal(extract(model, 'BALANCE_OF("Emergency Fund")'), "emergencyFund");
	assert.equal(extract(model, "25000"), "amount");
	assert.equal(model.value.slot.expr, "emergencyFund");
	assert.equal(model.badge.text, "{emergencyFund / amount | percent} of goal");
	assert.equal(model.badge.toneFormula, 'IF(emergencyFund >= amount, "good", "neutral")');
	assert.equal(model.notes[0].slot.expr, "amount - 1");
	assert.deepEqual(
		model.values.map((v) => v.name),
		["amount", "emergencyFund"],
	);
	assert.deepEqual(repeats(model), []);

	renameValue(model, "amount", "goal");
	assert.equal(model.badge.text, "{emergencyFund / goal | percent} of goal");
	assert.deepEqual(usesOf(model, "goal"), ["Note 1", "Badge", "Badge color"]);
	// A function of the same name and a longer name stay as they are.
	model.value.slot.expr = "goal(1) + goals + goal";
	renameValue(model, "goal", "target2");
	assert.equal(model.value.slot.expr, "goal(1) + goals + target2");
});
