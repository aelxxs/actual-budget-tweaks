import { type Model, emptyBadge, emptyNote, emptyPart, newModel } from "./builder";

/** A ready-made card. `queries` are the query names it reads, which the page has to define. */
export interface Template {
	name: string;
	description: string;
	queries: string[];
	build: () => Model;
}

const slot = (expr: string, format: Model["value"]["slot"]["format"] = "money", digits = "") => ({
	expr,
	format,
	digits,
});

export const TEMPLATES: Template[] = [
	{
		name: "Emergency fund",
		description: "A savings account against a goal, with what's left to save",
		queries: [],
		build: () => {
			const model = newModel();
			model.icon = "piggy-bank";
			model.target = { ...model.target, kind: "fixed", amount: "10,000" };
			model.status = { ...model.status, kind: "target" };
			model.status.names = { ...model.status.names, good: "Funded", below: "Saving" };
			model.badge = emptyBadge(model);
			model.notes.push(emptyNote(model));
			model.parts.push(emptyPart("bar", model));
			return model;
		},
	},
	{
		name: "Savings rate",
		description: "How much of this month's income you kept",
		queries: ["income", "spend"],
		build: () => {
			const model = newModel();
			model.values = [{ name: "saved", expr: 'QUERY("income") - QUERY("spend")' }];
			model.value.source.kind = "custom";
			model.value.slot = slot('saved / QUERY("income")', "percent", "1");
			model.value.suffix = "of pay kept";
			model.status = { ...model.status, kind: "levels", warn: "20%", bad: "10%" };
			model.badge = { ...emptyBadge(model), mode: "status" };
			model.notes.push({ preset: "custom", slot: slot("saved"), text: "saved this month" });
			model.parts.push(emptyPart("meter", model));
			return model;
		},
	},
	{
		name: "Free lattes",
		description: "Interest earned, counted in coffees",
		queries: ["interest"],
		build: () => {
			const model = newModel();
			model.icon = "coffee";
			model.values = [{ name: "latte", expr: "6", edit: true }];
			model.value.source = { ...model.value.source, kind: "query", query: "interest" };
			model.value.modifier = { kind: "divide", divisor: "latte" };
			model.value.slot = slot("", "number", "0");
			model.value.tone = "";
			model.value.suffix = "free lattes";
			model.notes.push({
				preset: "custom",
				slot: slot('QUERY("interest")'),
				text: "of interest this year",
			});
			return model;
		},
	},
	{
		name: "Hours worked for fun",
		description: "This month's fun spending in hours of work",
		queries: ["wants"],
		build: () => {
			const model = newModel();
			model.values = [{ name: "hourlyWage", expr: "25", edit: true }];
			model.value.source = { ...model.value.source, kind: "query", query: "wants" };
			model.value.modifier = { kind: "divide", divisor: "hourlyWage" };
			model.value.slot = slot("", "number", "1");
			model.value.tone = "";
			model.value.suffix = "hours worked for fun";
			model.notes.push({ preset: "custom", slot: slot('QUERY("wants")'), text: "on wants" });
			return model;
		},
	},
	{
		name: "Freedom runway",
		description: "How many months your cash would cover",
		queries: [],
		build: () => {
			const model = newModel();
			model.values = [{ name: "monthlySpend", expr: "3000", edit: true }];
			model.value.modifier = { kind: "divide", divisor: "monthlySpend" };
			model.value.slot = slot("", "number", "1");
			model.value.suffix = "months";
			model.status = { ...model.status, kind: "levels", warn: "6", bad: "3" };
			model.status.names = {
				...model.status.names,
				good: "Comfortable",
				warn: "Thin",
				bad: "Short",
			};
			model.badge = { ...emptyBadge(model), mode: "status" };
			const bar = emptyPart("bar", model);
			if (bar.kind === "bar") {
				bar.from = "0";
				bar.to = "12";
				bar.ticks = [
					{ text: "3", at: "3" },
					{ text: "6", at: "6" },
				];
				bar.end = "12 months";
			}
			model.parts.push(bar);
			return model;
		},
	},
	{
		name: "Burn rate",
		description: "Spending per day so far this period",
		queries: ["spend"],
		build: () => {
			const model = newModel();
			model.icon = "flame";
			model.value.source = { ...model.value.source, kind: "query", query: "spend" };
			model.value.modifier = { kind: "perDay", divisor: "" };
			model.value.tone = "";
			model.value.suffix = "/ day";
			model.notes.push({ preset: "custom", slot: slot('QUERY("spend")'), text: "so far" });
			return model;
		},
	},
	{
		name: "Paycheck left",
		description: "What's left of this month's pay, and days to the next one",
		queries: ["income", "spend"],
		build: () => {
			const model = newModel();
			model.values = [
				{ name: "payday", expr: "15", edit: true },
				{
					name: "daysToPay",
					expr: "IF(DAY(TODAY()) < payday, payday - DAY(TODAY()), DAY(EOMONTH(TODAY(), 0)) - DAY(TODAY()) + payday)",
				},
			];
			model.value.source = {
				...model.value.source,
				kind: "query",
				query: "income",
				combine: "minus",
				other: { kind: "query", accounts: [], query: "spend", count: false },
			};
			model.value.tone = "";
			model.value.suffix = "left";
			model.notes.push({
				preset: "custom",
				slot: slot("daysToPay", "number", "0"),
				text: "days to payday",
			});
			return model;
		},
	},
];

/** The query names a template reads that the page doesn't define. */
export const missingQueries = (template: Template, queries: string[]) =>
	template.queries.filter((name) => !queries.includes(name));
