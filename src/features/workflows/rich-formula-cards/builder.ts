// No imports: scripts/formula-template.test.mjs loads this file on its own.

/*
 * The Builder's form, written to template text. Named values and ranges only live in the form,
 * so ABT keeps the form beside the formula it wrote; a template read back without it fills a
 * plainer form (no names, ranges of 0 to 1), or null when the form can't hold it.
 */

/**
 * "formula" takes the color from `toneFormula`, which gives one of the color words; "status"
 * takes it from the card's status, or none when the card has no status.
 */
export type Tone = "" | "good" | "warn" | "bad" | "neutral" | "formula" | "status";
/** "text" holds template text, braces and all; the rest wrap a single formula. */
export type Format = "" | "money" | "number" | "percent" | "text";

export interface Slot {
	expr: string;
	format: Format;
	/** Decimal places for number and percent; empty for their default. */
	digits: string;
}

/** A formula given a name, which every later field can use in its place. */
export interface Named {
	name: string;
	expr: string;
}

/** Where the value comes from; "custom" is the value slot's own formula. */
export interface Source {
	kind: "custom" | "accounts" | "query";
	accounts: string[];
	query: string;
	/** For a query: count its transactions instead of totalling them. */
	count: boolean;
}

/** What the value is measured against. "goal" is the budget goal of a query's categories. */
export interface Target {
	kind: "none" | "fixed" | "goal" | "custom";
	amount: string;
	query: string;
	expr: string;
}

export type Level = "good" | "warn" | "bad" | "below";

/**
 * One rule for the card's good, warning and bad. "target" is good once the value reaches the
 * target and neutral ("below") until then; "levels" compares the value with thresholds.
 */
export interface Status {
	kind: "none" | "target" | "levels";
	better: "higher" | "lower";
	warn: string;
	bad: string;
	names: Record<Level, string>;
}

export interface Tick {
	text: string;
	/** Where it sits, in the same units as the bar's range. */
	at: string;
}

/*
 * Ranges and thresholds are in the card's own units: "20%", "1500", or a formula. An empty
 * `from` is 0 and an empty `to` is 1 (100%).
 */
export type Part =
	| {
			kind: "bar";
			tone: Tone;
			toneFormula: string;
			/** "progress" fills to the target, "value" places the value in the range. */
			preset: "progress" | "value" | "custom";
			/** "target" labels the end with the target. */
			endPreset: "target" | "custom";
			fill: string;
			from: string;
			to: string;
			start: string;
			end: string;
			ticks: Tick[];
	  }
	/** Its bands are the status thresholds, in the units of what it measures. */
	| { kind: "meter"; preset: "value" | "custom"; measure: string; from: string; to: string }
	| { kind: "dots"; tone: Tone; toneFormula: string; filled: string; total: string }
	| { kind: "split"; parts: { label: string; amount: Slot }[] };

/** "percent" is the value as a share of the target; "status" names the status level. */
export interface Badge {
	mode: "custom" | "percent" | "status";
	text: string;
	tone: Tone;
	toneFormula: string;
}

export interface Note {
	/** "remaining" is what's left to reach the target, or that it's reached. */
	preset: "remaining" | "custom";
	slot: Slot;
	text: string;
}

/** Bumped when the form's shape changes, so a form saved in an older shape is read again. */
export const MODEL_VERSION = 2;

export interface Model {
	version: number;
	values: Named[];
	icon: string;
	value: { source: Source; slot: Slot; tone: Tone; toneFormula: string; suffix: string };
	target: Target;
	status: Status;
	badge: Badge | null;
	notes: Note[];
	parts: Part[];
}

/** Names the card defines from its value, target and status, usable in any field. */
export const DERIVED = ["value", "target", "remaining", "progress", "status"] as const;

const TONES = ["good", "warn", "bad", "neutral"];
const FORMATS = ["money", "number", "percent"];
const NUMBER = /^-?\d*\.?\d+$/;
export const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const emptySlot = (): Slot => ({ expr: "", format: "", digits: "" });

const emptySource = (): Source => ({ kind: "custom", accounts: [], query: "", count: false });
const emptyTarget = (): Target => ({ kind: "none", amount: "", query: "", expr: "" });
export const emptyStatus = (): Status => ({
	kind: "none",
	better: "higher",
	warn: "",
	bad: "",
	names: { good: "On track", warn: "Close", bad: "Behind", below: "Below target" },
});

/** The form a template reads into: every field its own formula, nothing from presets. */
export function emptyModel(): Model {
	return {
		version: MODEL_VERSION,
		values: [],
		icon: "",
		value: { source: emptySource(), slot: emptySlot(), tone: "", toneFormula: "", suffix: "" },
		target: emptyTarget(),
		status: emptyStatus(),
		badge: null,
		notes: [],
		parts: [],
	};
}

/** A new card's form, which starts from an account balance and takes colors from its status. */
export function newModel(): Model {
	const model = emptyModel();
	model.value.source.kind = "accounts";
	model.value.slot.format = "money";
	model.value.tone = "status";
	return model;
}

export function emptyNote(model: Model): Note {
	return { preset: hasTarget(model) ? "remaining" : "custom", slot: emptySlot(), text: "" };
}

export function emptyBadge(model: Model): Badge {
	const mode = hasTarget(model) ? "percent" : model.status.kind !== "none" ? "status" : "custom";
	return { mode, text: "", tone: "status", toneFormula: "" };
}

export function emptyPart(kind: Part["kind"], model?: Model): Part {
	const target = !!model && hasTarget(model);
	if (kind === "bar") {
		return {
			kind,
			tone: model ? "status" : "",
			toneFormula: "",
			preset: target ? "progress" : model ? "value" : "custom",
			endPreset: target ? "target" : "custom",
			fill: "",
			from: "",
			to: "",
			start: "",
			end: "",
			ticks: [],
		};
	}
	if (kind === "meter") {
		return { kind, preset: model ? "value" : "custom", measure: "", from: "0%", to: "100%" };
	}
	if (kind === "dots") {
		return { kind, tone: model ? "status" : "", toneFormula: "", filled: "", total: "" };
	}
	return {
		kind,
		parts: [
			{ label: "", amount: emptySlot() },
			{ label: "", amount: emptySlot() },
		],
	};
}

/** Splits at top-level separators, past {braces} and the strings inside them. */
function split(text: string, separator: RegExp): string[] {
	const pieces: string[] = [];
	let depth = 0;
	let quoted = false;
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (depth > 0 && c === '"') {
			quoted = !quoted;
		} else if (quoted) {
			continue;
		} else if (c === "{") {
			depth++;
		} else if (c === "}") {
			depth--;
		} else if (depth === 0 && separator.test(c)) {
			pieces.push(text.slice(start, i));
			start = i + 1;
		}
	}
	pieces.push(text.slice(start));
	return pieces.map((piece) => piece.trim());
}

const pipes = (text: string) => split(text, /\|/);
const words = (text: string) => split(text, /[\s|]/).filter(Boolean);

// A leading formula is a color when it gives one of the color words, as in `IF(x, "good", "bad")`.
const TONE_WORD = /"\s*(good|warn|bad|neutral)\s*"/i;

function toned(text: string): { tone: Tone; toneFormula: string; rest: string } {
	const end = text.startsWith("{") ? closeOf(text) : -1;
	const after = end < 0 ? "" : text.slice(end + 1);
	if (end > 0 && TONE_WORD.test(text.slice(1, end)) && /^(\s+\S|\{)/.test(after)) {
		return { tone: "formula", toneFormula: text.slice(1, end).trim(), rest: after.trim() };
	}
	const match = text.match(/^(\w+)\s+(.*)$/);
	return match && TONES.includes(match[1])
		? { tone: match[1] as Tone, toneFormula: "", rest: match[2] }
		: { tone: "", toneFormula: "", rest: text };
}

/** The index of the } closing a { at the start of `text`, or -1. */
function closeOf(text: string): number {
	let depth = 0;
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === '"') {
			quoted = !quoted;
		} else if (!quoted && c === "{") {
			depth++;
		} else if (!quoted && c === "}" && --depth === 0) {
			return i;
		}
	}
	return -1;
}

/** The inside of `{…}` when one pair of braces wraps the whole text. */
function braced(text: string): string | null {
	return text.startsWith("{") && closeOf(text) === text.length - 1
		? text.slice(1, -1).trim()
		: null;
}

/** Puts each named value's formula in place of its name, outside strings and calls. */
function substitute(expr: string, defs: Map<string, string>): string {
	let out = "";
	let quoted = false;
	for (let i = 0; i < expr.length; i++) {
		const c = expr[i];
		if (c === '"') {
			quoted = !quoted;
		}
		const starts = !quoted && /[A-Za-z_]/.test(c) && !/[A-Za-z0-9_.]/.test(expr[i - 1] ?? "");
		if (!starts) {
			out += c;
			continue;
		}
		const name = expr.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/)![0];
		const call = /^\s*\(/.test(expr.slice(i + name.length));
		const def = defs.get(name);
		out += def !== undefined && !call ? `(${def})` : name;
		i += name.length - 1;
	}
	return out;
}

/** The names a form defines, each already holding the ones above it. */
function definitions(values: Named[]): Map<string, string> {
	const defs = new Map<string, string>();
	for (const value of values) {
		const name = value.name.trim();
		const derived = (DERIVED as readonly string[]).includes(name);
		if (NAME.test(name) && !derived && value.expr.trim() && !defs.has(name)) {
			defs.set(name, substitute(value.expr.trim(), defs));
		}
	}
	return defs;
}

/** Template text with named values put in place inside each {formula | format}. */
function fillBraces(text: string, defs: Map<string, string>): string {
	let out = "";
	let i = 0;
	while (i < text.length) {
		const end = text[i] === "{" ? closeOf(text.slice(i)) : -1;
		if (end < 0) {
			out += text[i++];
			continue;
		}
		const [expr, ...format] = split(text.slice(i + 1, i + end), /\|/);
		out += `{${[substitute(expr, defs), ...format].join(" | ")}}`;
		i += end + 1;
	}
	return out;
}

function readSlot(text: string): Slot {
	const inner = braced(text);
	if (inner === null) {
		return { expr: text, format: text ? "text" : "", digits: "" };
	}
	const [expr, format = ""] = split(inner, /\|/);
	const [name = "", digits = ""] = format.split(/\s+/);
	return FORMATS.includes(name) && /^\d?$/.test(digits)
		? { expr, format: name as Format, digits }
		: { expr: inner, format: "", digits: "" };
}

function writeSlot(slot: Slot, defs: Map<string, string>): string {
	if (!slot.expr.trim() || slot.format === "text") {
		return fillBraces(slot.expr.trim(), defs);
	}
	const format = slot.format ? ` | ${slot.format}${slot.digits ? ` ${slot.digits}` : ""}` : "";
	return `{${substitute(slot.expr.trim(), defs)}${format}}`;
}

/** A number or a formula that gives one; null for text, which a number slot can't hold. */
function readNumber(text: string): string | null {
	if (NUMBER.test(text)) {
		return text;
	}
	const inner = braced(text);
	return inner !== null && split(inner, /\|/).length === 1 ? inner : null;
}

const writeNumber = (expr: string) =>
	NUMBER.test(expr.trim()) ? expr.trim() : expr.trim() ? `{${expr.trim()}}` : "";

/** A field in the card's units as a number ("20%" is 0.2), or null when it's a formula. */
export function unitNumber(text: string): number | null {
	const plain = text.trim().replace(/[\s,]/g, "");
	const percent = plain.match(/^(-?\d*\.?\d+)%$/);
	if (percent) {
		return Number(percent[1]) / 100;
	}
	return NUMBER.test(plain) ? Number(plain) : null;
}

const round = (n: number) => String(Math.round(n * 1e6) / 1e6);

/** A field in the card's units as a formula term; empty gives `fallback`. */
function term(text: string, fallback: number, defs: Map<string, string>): string {
	if (!text.trim()) {
		return String(fallback);
	}
	const n = unitNumber(text);
	return n === null ? `(${substitute(text.trim(), defs)})` : round(n);
}

/** Where `value` falls between `from` and `to`, as 0 to 1. */
function fraction(value: string, from: string, to: string, defs: Map<string, string>): string {
	const x = term(value, 0, defs);
	const f = term(from, 0, defs);
	const t = term(to, 1, defs);
	const numbers = [x, f, t].map(Number);
	if (numbers.every(Number.isFinite)) {
		return round((numbers[0] - numbers[1]) / (numbers[2] - numbers[1] || 1));
	}
	if (f === "0" && t === "1") {
		return unitNumber(value) === null ? substitute(value.trim(), defs) : x;
	}
	return f === "0" ? `${x} / ${t}` : `(${x} - ${f}) / (${t} - ${f})`;
}

/** The part a line describes, or why the form can't show it. A meter sets the status. */
function readPart(key: string, text: string, model: Model): Part | string {
	if (key === "bar") {
		const { tone, toneFormula, rest } = toned(text);
		const [first = "", ...after] = pipes(rest);
		const [fill, ...firstLabel] = words(first);
		const labels = [firstLabel.join(" "), ...after].filter(Boolean);
		const ticks: Tick[] = [];
		const plain: string[] = [];
		for (const label of labels) {
			const at = label.match(/^(.*)@\s*(\S+)$/);
			if (at) {
				ticks.push({ text: at[1].trim(), at: at[2] });
			} else {
				plain.push(label);
			}
		}
		const value = fill === undefined ? null : readNumber(fill);
		if (value === null) {
			return "The bar's fill isn't a number or a single formula.";
		}
		if (plain.length > 2) {
			return "The bar has more than a start and an end label.";
		}
		// One label on its own sits at the bar's end.
		const [start, end] = plain.length === 2 ? plain : ["", plain[0] ?? ""];
		return {
			kind: "bar",
			tone,
			toneFormula,
			preset: "custom",
			endPreset: "custom",
			fill: value,
			from: "",
			to: "",
			start,
			end,
			ticks,
		};
	}
	if (key === "meter") {
		const [measure, warn, bad = "", ...extra] = words(text).map(readNumber);
		if (measure == null || warn == null || bad === null || extra.length) {
			return "The meter needs a value and one or two thresholds, each a number or a single formula.";
		}
		// One threshold splits good from bad; two list warn then bad, rising when lower is better.
		const levels = (better: Status["better"], warn: string, bad: string) => {
			model.status = { ...model.status, kind: "levels", better, warn, bad };
		};
		if (bad === "") {
			levels("lower", "", warn);
		} else if (warn === bad) {
			levels("higher", "", bad);
		} else {
			levels(Number(warn) > Number(bad) ? "higher" : "lower", warn, bad);
		}
		return { kind: "meter", preset: "custom", measure, from: "", to: "" };
	}
	if (key === "dots") {
		const { tone, toneFormula, rest } = toned(text);
		const [filled, total, ...extra] = words(rest).map(readNumber);
		return filled == null || total == null || extra.length
			? "The dots need a filled count and a total, each a number or a single formula."
			: { kind: "dots", tone, toneFormula, filled, total };
	}
	const parts = pipes(text).map((part) => {
		const pieces = split(part, /\s/).filter(Boolean);
		const amount = pieces.pop() ?? "";
		return { label: pieces.join(" "), amount: readSlot(amount) };
	});
	return parts.length >= 2 ? { kind: "split", parts } : "The split needs at least two parts.";
}

function readNote(text: string): Note {
	// A card bolds a note's first amount when nothing else is marked, so `**{…}**` reads as plain.
	const bold = text.startsWith("**{");
	const body = bold ? text.slice(2) : text;
	const end = body.startsWith("{") ? closeOf(body) : -1;
	const after = end < 0 ? "" : body.slice(end + 1);
	if (end < 0 || (bold && (!after.startsWith("**") || after.slice(2).includes("**")))) {
		return { preset: "custom", slot: emptySlot(), text };
	}
	const slot = readSlot(body.slice(0, end + 1));
	return slot.format === "text"
		? { preset: "custom", slot: emptySlot(), text }
		: { preset: "custom", slot, text: (bold ? after.slice(2) : after).trim() };
}

const KEY = /^(value|note|badge|icon|bar|meter|dots|split):\s*(.*)$/;

/** The form for a template, or why the form can't show it. */
function read(template: string): Model | string {
	const model = emptyModel();
	const lines = template
		.split("\n")
		.map((l) => l.trim())
		.filter(Boolean);
	if (lines.length && !lines.some((line) => KEY.test(line))) {
		return "It's a plain formula, not card lines such as value and note.";
	}
	for (const [i, line] of lines.entries()) {
		const match = line.match(KEY);
		if (!match) {
			const start = line.length > 30 ? `${line.slice(0, 30)}…` : line;
			return `Line ${i + 1}, "${start}", isn't a card part like value: or note:.`;
		}
		const [, key, text] = match;
		if (key === "icon") {
			model.icon = text;
		} else if (key === "value") {
			const { tone, toneFormula, rest } = toned(text);
			const [main = "", ...suffix] = pipes(rest);
			model.value = {
				...model.value,
				slot: readSlot(main),
				tone,
				toneFormula,
				suffix: suffix.join(" | "),
			};
		} else if (key === "badge") {
			const { tone, toneFormula, rest } = toned(text);
			model.badge = { mode: "custom", text: rest, tone, toneFormula };
		} else if (key === "note") {
			model.notes.push(readNote(text));
		} else {
			const part = readPart(key, text, model);
			if (typeof part === "string") {
				return part;
			}
			model.parts.push(part);
		}
	}
	return model;
}

/** The form for a template, or null when the template has something the form can't show. */
export function readModel(template: string): Model | null {
	const model = read(template);
	return typeof model === "string" ? null : model;
}

/** Why the form can't show a template, or null when it can. */
export function unreadable(template: string): string | null {
	const model = read(template);
	return typeof model === "string" ? model : null;
}

const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;

/** The value's formula from its source, before its format. */
function sourceExpr(model: Model, defs: Map<string, string>): string {
	const { source, slot } = model.value;
	if (source.kind === "accounts") {
		return source.accounts.map((name) => `BALANCE_OF(${quote(name)})`).join(" + ");
	}
	if (source.kind === "query") {
		const fn = source.count ? "QUERY_COUNT" : "QUERY";
		return source.query ? `${fn}(${quote(source.query)})` : "";
	}
	return slot.expr.trim() && slot.format !== "text" ? substitute(slot.expr.trim(), defs) : "";
}

function targetExpr(model: Model, defs: Map<string, string>): string {
	const { target } = model;
	if (target.kind === "fixed") {
		return target.amount.trim() ? term(target.amount, 0, defs) : "";
	}
	if (target.kind === "goal") {
		const q = quote(target.query);
		return target.query
			? `BUDGET_QUERY("goal", QUERY_EXTRACT_CATEGORIES(${q}), QUERY_EXTRACT_TIMEFRAME_START(${q}), QUERY_EXTRACT_TIMEFRAME_END(${q}))`
			: "";
	}
	if (target.kind === "custom") {
		return target.expr.trim() ? substitute(target.expr.trim(), defs) : "";
	}
	return "";
}

export const hasTarget = (model: Model) => !!targetExpr(model, new Map());

const toneOf = (level: Level) => (level === "below" ? "neutral" : level);

/** The status as one formula whose levels each give `pick(level)`; null without a status. */
function statusFormula(
	model: Model,
	defs: Map<string, string>,
	pick: (level: Level) => string,
): string | null {
	const value = defs.get("value");
	const { status } = model;
	if (!value) {
		return null;
	}
	if (status.kind === "target") {
		const target = defs.get("target");
		return target ? `IF((${value}) >= (${target}), ${pick("good")}, ${pick("below")})` : null;
	}
	if (status.kind !== "levels" || (!status.warn.trim() && !status.bad.trim())) {
		return null;
	}
	const higher = status.better === "higher";
	const past = (threshold: string) =>
		`(${value}) ${higher ? "<" : ">="} ${term(threshold, 0, defs)}`;
	let formula = pick("good");
	if (status.warn.trim()) {
		formula = `IF(${past(status.warn)}, ${pick("warn")}, ${formula})`;
	}
	if (status.bad.trim()) {
		formula = `IF(${past(status.bad)}, ${pick("bad")}, ${formula})`;
	}
	return formula;
}

/** The named values with the card's own (value, target, remaining, progress, status) added. */
function cardDefinitions(model: Model): Map<string, string> {
	const defs = definitions(model.values);
	const value = sourceExpr(model, defs);
	const target = targetExpr(model, defs);
	if (value) {
		defs.set("value", value);
	}
	if (target) {
		defs.set("target", target);
	}
	if (value && target) {
		defs.set("remaining", `MAX((${target}) - (${value}), 0)`);
		// Empty rather than an error when there's no target to divide by.
		defs.set("progress", `IF((${target}) = 0, 0, (${value}) / (${target}))`);
	}
	const status = statusFormula(model, defs, (level) => quote(toneOf(level)));
	if (status) {
		defs.set("status", status);
	}
	return defs;
}

/** The card's own names that have a formula, for the fields that can use them. */
export function derivedNames(model: Model): string[] {
	const defs = cardDefinitions(model);
	return DERIVED.filter((name) => defs.has(name));
}

function withTone(
	owner: { tone: Tone; toneFormula?: string },
	text: string,
	defs: Map<string, string>,
): string {
	if (owner.tone === "status") {
		const status = defs.get("status");
		return status ? `{${status}} ${text}` : text;
	}
	if (owner.tone !== "formula") {
		return owner.tone ? `${owner.tone} ${text}` : text;
	}
	const formula = owner.toneFormula?.trim();
	return formula ? `{${substitute(formula, defs)}} ${text}` : text;
}

type Meter = Extract<Part, { kind: "meter" }>;

/** A meter draws once it has something to measure and a threshold. */
function meterReady(meter: Meter, model: Model, defs: Map<string, string>): boolean {
	const { status } = model;
	const measured = meter.preset === "value" ? defs.has("value") : !!meter.measure.trim();
	return measured && status.kind === "levels" && (!!status.warn.trim() || !!status.bad.trim());
}

function writePart(part: Part, model: Model, defs: Map<string, string>): string | null {
	if (part.kind === "bar") {
		const fill = { progress: "progress", value: "value", custom: part.fill.trim() }[part.preset];
		if (!fill || (part.preset !== "custom" && !defs.has(fill))) {
			return null;
		}
		const [from, to] = part.preset === "progress" ? ["", ""] : [part.from, part.to];
		const end =
			part.endPreset === "target" && defs.has("target") ? "{target | money} goal" : part.end;
		const labels = [
			fillBraces(part.start.trim(), defs),
			...part.ticks
				.filter((tick) => tick.text.trim() && tick.at.trim())
				.map(
					(tick) =>
						`${fillBraces(tick.text.trim(), defs)}@${writeNumber(fraction(tick.at, from, to, defs))}`,
				),
			fillBraces(end.trim(), defs),
		].filter(Boolean);
		const filled = writeNumber(fraction(fill, from, to, defs));
		return `bar: ${withTone(part, [filled, ...labels].join(" | "), defs)}`;
	}
	if (part.kind === "meter") {
		if (!meterReady(part, model, defs)) {
			return null;
		}
		const { status } = model;
		const at = (text: string) => writeNumber(fraction(text, part.from, part.to, defs));
		const higher = status.better === "higher";
		const measure = at(part.preset === "value" ? "value" : part.measure);
		// The text lists warn then bad, falling when higher is better. A missing one becomes the
		// far end, or for bad alone the same value twice, so the direction still reads.
		if (!status.bad.trim()) {
			return `meter: ${measure} ${at(status.warn)} ${higher ? "0" : "1"}`;
		}
		if (!status.warn.trim()) {
			return `meter: ${measure} ${at(status.bad)}${higher ? ` ${at(status.bad)}` : ""}`;
		}
		return `meter: ${measure} ${at(status.warn)} ${at(status.bad)}`;
	}
	if (part.kind === "dots") {
		const filled = writeNumber(part.filled.trim() ? substitute(part.filled.trim(), defs) : "");
		const total = writeNumber(part.total.trim() ? substitute(part.total.trim(), defs) : "");
		return filled && total ? `dots: ${withTone(part, `${filled} ${total}`, defs)}` : null;
	}
	const parts = part.parts
		.map((p) =>
			[fillBraces(p.label.trim(), defs), writeSlot(p.amount, defs)].filter(Boolean).join(" "),
		)
		.filter(Boolean);
	return parts.length >= 2 ? `split: ${parts.join(" | ")}` : null;
}

function writeBadge(model: Model, defs: Map<string, string>): string | null {
	const badge = model.badge;
	if (badge?.mode === "custom") {
		const text = fillBraces(badge.text.trim(), defs);
		return text ? `badge: ${withTone(badge, text, defs)}` : null;
	}
	if (badge?.mode === "percent") {
		return defs.has("progress")
			? `badge: ${withTone(badge, fillBraces("{progress | percent} of goal", defs), defs)}`
			: null;
	}
	if (badge?.mode === "status") {
		const { names } = model.status;
		const formula = statusFormula(model, defs, (level) =>
			quote(`${toneOf(level)} ${names[level].trim() || "\u2013"}`),
		);
		return formula ? `badge: {${formula}}` : null;
	}
	return null;
}

function writeNote(note: Note, defs: Map<string, string>): string {
	if (note.preset === "remaining") {
		const value = defs.get("value");
		const target = defs.get("target");
		return value && target
			? `{IF((${value}) >= (${target}), "**Goal reached**", "**" & FORMATCURRENCY(${defs.get("remaining")}) & "** to go")}`
			: "";
	}
	return [writeSlot(note.slot, defs), fillBraces(note.text.trim(), defs)].filter(Boolean).join(" ");
}

/** The template a form writes; empty fields and unfinished parts leave their line out. */
export function writeModel(model: Model): string {
	const defs = cardDefinitions(model);
	const slot = model.value.slot;
	const value =
		model.value.source.kind === "custom"
			? writeSlot(slot, defs)
			: writeSlot(
					{
						...slot,
						expr: sourceExpr(model, defs),
						format: slot.format === "text" ? "" : slot.format,
					},
					new Map(),
				);
	const suffix = fillBraces(model.value.suffix.trim(), defs);
	return [
		model.icon.trim() && `icon: ${model.icon.trim()}`,
		value && `value: ${withTone(model.value, suffix ? `${value} | ${suffix}` : value, defs)}`,
		writeBadge(model, defs),
		...model.notes
			.map((note) => writeNote(note, defs))
			.filter(Boolean)
			.map((note) => `note: ${note}`),
		...model.parts.map((part) => writePart(part, model, defs)),
	]
		.filter(Boolean)
		.join("\n");
}
