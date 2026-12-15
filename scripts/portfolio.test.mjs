import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
import { SourceTextModule } from "node:vm";

async function load(file) {
	const source = await readFile(
		new URL(`../src/features/workflows/portfolio/lib/${file}`, import.meta.url),
		"utf8",
	);
	const module = new SourceTextModule(stripTypeScriptTypes(source));
	await module.link(() => {
		throw new Error(`${file} should have no imports`);
	});
	await module.evaluate();
	return module.namespace;
}

const calc = await load("calculations.ts");
const { parseDecimal, toInput } = await load("numbers.ts");
const { readPortfolio } = await load("records.ts");
const { parseChart, parseSearch, priceOnOrBefore } = await load("market.ts");

let next = 0;
const tx = (fields) => ({
	id: `t${++next}`,
	accountId: "broker",
	assetId: "fund",
	side: "buy",
	date: "2026-01-01",
	settlementDate: "",
	quantity: 10,
	unitPrice: 100,
	currency: "EUR",
	rate: 1,
	costs: { brokerage: 0, tax: 0, other: 0, otherLabel: "" },
	allocations: [],
	reference: "",
	notes: "",
	createdAt: next,
	...fields,
});
const asset = { id: "fund", price: 150, rate: 1 };
const close = (actual, expected) =>
	assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} isn't ${expected}`);

test("a purchase costs its price, fees and exchange rate", () => {
	const bought = tx({ rate: 0.9, costs: { brokerage: 5, tax: 3, other: 2, otherLabel: "" } });
	const [held] = calc.holdings(calc.replay([bought]).positions, [asset]);
	close(held.cost, 909);
	close(held.value, 1500);
	close(calc.netTotal(bought), 1010);
	close(calc.netTotal({ ...bought, side: "sell" }), 990);
});

test("a sale takes the oldest units first", () => {
	const { positions, oversold } = calc.replay([
		tx({ date: "2026-03-01", side: "sell", quantity: 15 }),
		tx({ date: "2026-02-01", unitPrice: 200 }),
		tx({ date: "2026-01-01", unitPrice: 100 }),
	]);
	assert.deepEqual([...oversold], []);
	close(positions[0].quantity, 5);
	close(positions[0].cost, 1000);
});

test("buying and selling on one day works whichever was entered first", () => {
	const { positions, oversold } = calc.replay([tx({ side: "sell" }), tx({})]);
	assert.equal(oversold.length, 0);
	assert.equal(positions.length, 0);
});

test("fractions sold off in parts leave nothing behind", () => {
	const { positions, oversold } = calc.replay([
		tx({ quantity: 0.3 }),
		tx({ side: "sell", quantity: 0.1, date: "2026-02-01" }),
		tx({ side: "sell", quantity: 0.2, date: "2026-02-02" }),
	]);
	assert.equal(positions.length, 0);
	assert.equal(oversold.length, 0);
});

test("a sale needs units its owner holds in that account at the time", () => {
	const bought = tx({ allocations: [{ ownerId: "ann", quantity: 10 }] });
	const sale = (fields) =>
		tx({
			side: "sell",
			date: "2026-02-01",
			allocations: [{ ownerId: "ann", quantity: 10 }],
			...fields,
		});
	const breaks = (fields) => calc.breaksSales([bought], [bought, sale(fields)]);
	assert.equal(breaks({}), false);
	assert.equal(breaks({ accountId: "other" }), true);
	assert.equal(breaks({ date: "2025-12-31" }), true);
	assert.equal(breaks({ allocations: [{ ownerId: "bob", quantity: 10 }] }), true);
	// Removing the purchase breaks the sale; a sale already broken doesn't block other changes.
	const sold = sale({});
	assert.equal(calc.breaksSales([bought, sold], [sold]), true);
	assert.equal(calc.breaksSales([sold], [sold, tx({ assetId: "x" })]), false);
});

test("a shared transaction divides its costs by units", () => {
	const shared = tx({
		costs: { brokerage: 10, tax: 0, other: 0, otherLabel: "" },
		allocations: [
			{ ownerId: "ann", quantity: 7.5 },
			{ ownerId: "bob", quantity: 2.5 },
		],
	});
	const { positions } = calc.replay([shared]);
	const [bob] = calc.holdings(positions, [asset], new Set(["bob"]));
	close(bob.cost, 252.5);
	close(bob.value, 375);
	const part = calc.scopeToOwners(shared, new Set(["bob"]));
	close(calc.netTotal(part), 252.5);
	assert.equal(calc.scopeToOwners(shared, new Set(["cas"])), null);
});

test("yearly growth needs a year of prices", () => {
	close(
		calc
			.yearlyGrowth([
				{ date: "2024-01-01", price: 100 },
				{ date: "2026-01-01", price: 121 },
			])
			.toFixed(3),
		0.1,
	);
	assert.equal(
		calc.yearlyGrowth([
			{ date: "2026-01-01", price: 100 },
			{ date: "2026-02-01", price: 120 },
		]),
		null,
	);
});

test("numbers read the same with either decimal mark", () => {
	for (const mark of [".", ","]) {
		assert.equal(parseDecimal("10.5", mark), 10.5);
		assert.equal(parseDecimal("10,5", mark), 10.5);
		assert.equal(parseDecimal("0,125", mark), 0.125);
		assert.equal(parseDecimal("0.125", mark), 0.125);
		assert.equal(parseDecimal("1.234,56", mark), 1234.56);
		assert.equal(parseDecimal("1,234.56", mark), 1234.56);
		assert.equal(parseDecimal("1,234,567", mark), 1234567);
		assert.equal(parseDecimal("1 234", mark), 1234);
	}
	assert.equal(parseDecimal("1.234", ","), 1234);
	assert.equal(parseDecimal("1.234", "."), 1.234);
	for (const text of ["", "abc", "-5", "1e5", ".", "1,2.3,4", "1.2.3"]) {
		assert.equal(parseDecimal(text, "."), null, text);
	}
	assert.equal(toInput(0.1 + 0.2, ","), "0,3");
	assert.equal(toInput(100, "."), "100");
});

test("reads records, skipping emptied, malformed and foreign rows", () => {
	const data = readPortfolio({
		"abt-portfolio:currency": '"EUR"',
		"abt-portfolio:owner:a": '{"name":"Ann"}',
		"abt-portfolio:owner:b": null,
		"abt-portfolio:asset:x": '{"name":"Fund","price":"oops","rate":0,"type":"nft"}',
		"abt-portfolio:tx:bad": "{not json",
		"abt-portfolio:tx:empty": '{"quantity":0,"date":"2026-01-01"}',
		"abt-portfolio:tx:ok": '{"quantity":2,"date":"2026-01-01","side":"sell"}',
		"abt-portfolio:constructor:z": "{}",
		"abt:graph-view": "true",
	});
	assert.equal(data.currency, "EUR");
	assert.equal(data.owners.length, 1);
	assert.deepEqual(
		[data.assets[0].price, data.assets[0].rate, data.assets[0].type],
		[0, 1, "other"],
	);
	assert.deepEqual(
		data.transactions.map((t) => [t.id, t.side]),
		[["ok", "sell"]],
	);
});

const chart = (meta, timestamp = [], close = []) => ({
	chart: { result: [{ meta, timestamp, indicators: { quote: [{ close }] } }] },
});

test("prices in pence become pounds, and gaps are skipped", () => {
	const series = parseChart(
		chart(
			{ currency: "GBp", regularMarketPrice: 1250, regularMarketTime: 1797339316 },
			[1796803200, 1796889600],
			[1200, null],
		),
	);
	assert.equal(series.currency, "GBP");
	assert.deepEqual(
		series.points.map((p) => p.price),
		[12],
	);
	assert.equal(series.latest.price, 12.5);
	assert.equal(parseChart({ chart: { result: null } }), null);
});

test("a rate stamped at midnight in London summer time keeps its date", () => {
	const meta = { currency: "EUR", exchangeTimezoneName: "Europe/London" };
	const { points } = parseChart(chart(meta, [1759964400, 1760050800], [0.8600000143051147, 0.87]));
	assert.deepEqual(
		points.map((p) => p.date),
		["2025-10-09", "2025-10-10"],
	);
	assert.equal(priceOnOrBefore(points, "2025-10-09").price, 0.86);
	assert.equal(priceOnOrBefore(points, "2025-10-08"), null);
});

test("search keeps what can be held", () => {
	const found = parseSearch({
		quotes: [
			{ symbol: "VWCE.DE", longname: "All-World", quoteType: "ETF", exchDisp: "XETRA" },
			{ symbol: "EUR=X", quoteType: "CURRENCY" },
			{ name: "no symbol" },
		],
	});
	assert.deepEqual(
		found.map((r) => [r.symbol, r.name, r.type]),
		[["VWCE.DE", "All-World", "etf"]],
	);
});
