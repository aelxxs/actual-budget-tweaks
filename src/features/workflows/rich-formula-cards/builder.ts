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
	/** A template marks the values it expects you to change, such as an hourly wage. */
	edit?: boolean;
}

/** Account balances summed, or a query's total or count. */
export interface Basic {
	kind: "accounts" | "query";
	accounts: string[];
	query: string;
	/** For a query: count its transactions instead of totalling them. */
	count: boolean;
}

/**
 * Where the value comes from. "custom" is the value slot's own formula, "split" sums the split's
 * parts, and "share" is one part's share of them.
 */
export interface Source extends Omit<Basic, "kind"> {
	kind: "custom" | "accounts" | "query" | "split" | "share";
	/** For "share": the split part, by position. */
	part: number;
	/** Takes a second source away from the first, or divides by it. */
	combine: "none" | "minus" | "divide";
	other: Basic;
}

/** How the value is shown: per day of its query's period, as a share of the target, or divided. */
export interface Modifier {
	kind: "none" | "perDay" | "percent" | "divide";
	divisor: string;
}

/** The same figure from another query, such as last month's, as `previous`. */
export interface Compare {
	query: string;
	/** Scales the other period to how far into this month today is. */
	prorate: boolean;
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
	| { kind: "split"; parts: SplitPart[] };

/** A split part's amount comes from its source, or from `amount` when the source is custom. */
export interface SplitPart {
	label: string;
	source: Source;
	amount: Slot;
}

/**
 * "percent" is the value as a share of the target, "status" names the status level, "previous"
 * compares with the other period, and "next" names the next milestone.
 */
export interface Badge {
	mode: "custom" | "percent" | "status" | "previous" | "next";
	text: string;
	tone: Tone;
	toneFormula: string;
}

export interface Note {
	/** "remaining" is what's left to reach the target, or that it's reached; "previous" the other period. */
	preset: "remaining" | "previous" | "custom";
	slot: Slot;
	text: string;
}

/** Bumped when the form's shape changes, so a form saved in an older shape is read again. */
export const MODEL_VERSION = 2;

export interface Model {
	version: number;
	values: Named[];
	icon: string;
	value: {
		source: Source;
		modifier: Modifier;
		slot: Slot;
		tone: Tone;
		toneFormula: string;
		suffix: string;
	};
	target: Target;
	compare: Compare;
	status: Status;
	badge: Badge | null;
	notes: Note[];
	parts: Part[];
}

/** Names the card defines from its value, target and status, usable in any field. */
export const DERIVED = [
	"value",
	"target",
	"remaining",
	"progress",
	"status",
	"previous",
	"next",
] as const;

const TONES = ["good", "warn", "bad", "neutral"];
const FORMATS = ["money", "number", "percent"];
const NUMBER = /^-?\d*\.?\d+$/;
export const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const emptySlot = (): Slot => ({ expr: "", format: "", digits: "" });

const emptyBasic = (): Basic => ({ kind: "accounts", accounts: [], query: "", count: false });
export const emptySource = (kind: Source["kind"] = "custom"): Source => ({
	...emptyBasic(),
	kind,
	part: 0,
	combine: "none",
	other: emptyBasic(),
});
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
		value: {
			source: emptySource(),
			modifier: { kind: "none", divisor: "" },
			slot: emptySlot(),
			tone: "",
			toneFormula: "",
			suffix: "",
		},
		target: emptyTarget(),
		compare: { query: "", prorate: false },
		status: emptyStatus(),
		badge: null,
		notes: [],
		parts: [],
	};
}

/** A saved form with the fields added since it was saved filled in. */
export function normalize(saved: Model): Model {
	const base = emptyModel();
	const source = (s?: Partial<Source>): Source => ({
		...emptySource(),
		...s,
		other: { ...emptyBasic(), ...s?.other },
	});
	return {
		...base,
		...saved,
		value: {
			...base.value,
			...saved.value,
			source: source(saved.value?.source),
			modifier: { ...base.value.modifier, ...saved.value?.modifier },
		},
		target: { ...base.target, ...saved.target },
		compare: { ...base.compare, ...saved.compare },
		status: {
			...base.status,
			...saved.status,
			names: { ...base.status.names, ...saved.status?.names },
		},
		parts: (saved.parts ?? []).map((part) =>
			part.kind === "split"
				? { ...part, parts: part.parts.map((p) => ({ ...p, source: source(p.source) })) }
				: part,
		),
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
		parts: [emptySplitPart(!!model), emptySplitPart(!!model)],
	};
}

export const emptySplitPart = (fresh = true): SplitPart => ({
	label: "",
	source: emptySource(fresh ? "accounts" : "custom"),
	amount: { ...emptySlot(), format: fresh ? "money" : "" },
});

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
	return mapBraces(text, (expr) => substitute(expr, defs));
}

/** Template text with `fn` applied to the formula inside each {formula | format}. */
function mapBraces(text: string, fn: (expr: string) => string): string {
	let out = "";
	let i = 0;
	while (i < text.length) {
		const end = text[i] === "{" ? closeOf(text.slice(i)) : -1;
		if (end < 0) {
			out += text[i++];
			continue;
		}
		const [expr, ...format] = split(text.slice(i + 1, i + end), /\|/);
		out += `{${[fn(expr), ...format].join(" | ")}}`;
		i += end + 1;
	}
	return out;
}

/** The formulas inside a template text's braces. */
function bracedExprs(text: string): string[] {
	const found: string[] = [];
	mapBraces(text, (expr) => {
		found.push(expr);
		return expr;
	});
	return found;
}

/** A field of the form that holds a formula, or template text with formulas in braces. */
export interface Field {
	label: string;
	text: boolean;
	get: () => string;
	set: (value: string) => void;
}

/** Every field in the form a formula can sit in, named as the Builder shows it. */
export function fields(model: Model): Field[] {
	const out: Field[] = [];
	const add = <T>(label: string, owner: T, key: keyof T & string, text = false) => {
		out.push({
			label,
			text,
			get: () => String(owner[key] ?? ""),
			set: (value) => ((owner as Record<string, unknown>)[key] = value),
		});
	};
	for (const value of model.values) {
		add(`Named value ${value.name || "(unnamed)"}`, value, "expr");
	}
	add("Value", model.value.slot, "expr", model.value.slot.format === "text");
	add("Value label", model.value, "suffix", true);
	add("Value color", model.value, "toneFormula");
	add("Divided by", model.value.modifier, "divisor");
	add("Target", model.target, "expr");
	add("Warning threshold", model.status, "warn");
	add("Bad threshold", model.status, "bad");
	model.notes.forEach((note, i) => {
		add(`Note ${i + 1}`, note.slot, "expr", note.slot.format === "text");
		add(`Note ${i + 1} text`, note, "text", true);
	});
	if (model.badge) {
		add("Badge", model.badge, "text", true);
		add("Badge color", model.badge, "toneFormula");
	}
	for (const part of model.parts) {
		const name = part.kind[0].toUpperCase() + part.kind.slice(1);
		if (part.kind === "bar") {
			add("Bar fill", part, "fill");
			add("Bar color", part, "toneFormula");
			add("Bar range", part, "from");
			add("Bar range", part, "to");
			add("Bar label", part, "start", true);
			add("Bar label", part, "end", true);
			part.ticks.forEach((tick) => {
				add("Bar tick", tick, "at");
				add("Bar tick", tick, "text", true);
			});
		} else if (part.kind === "meter") {
			add("Meter", part, "measure");
			add("Meter range", part, "from");
			add("Meter range", part, "to");
		} else if (part.kind === "dots") {
			add("Dots", part, "filled");
			add("Dots", part, "total");
			add("Dots color", part, "toneFormula");
		} else {
			part.parts.forEach((piece, i) => {
				add(`${name} part ${i + 1}`, piece.amount, "expr", piece.amount.format === "text");
				add(`${name} part ${i + 1} label`, piece, "label", true);
			});
		}
	}
	return out;
}

/** The formulas a field holds: itself, or for template text the ones in its braces. */
const exprsOf = (field: Field) => (field.text ? bracedExprs(field.get()) : [field.get()]);

/** A field's text with `fn` applied to each formula in it. */
function mapField(field: Field, fn: (expr: string) => string) {
	const value = field.get();
	const next = field.text ? mapBraces(value, fn) : fn(value);
	if (next !== value) {
		field.set(next);
	}
}

/**
 * Each spot outside strings where `needle` starts, standing alone: not inside a longer name or
 * number, and for a name, not a function's.
 */
function spots(expr: string, needle: string): number[] {
	const found: number[] = [];
	const word = /^[A-Za-z_]\w*$/.test(needle);
	let quoted = false;
	for (let i = 0; i < expr.length; i++) {
		if (!quoted && expr.startsWith(needle, i)) {
			const before = expr[i - 1] ?? "";
			const after = expr.slice(i + needle.length);
			const alone = !/[\w.]/.test(before) && !/^[\w.]/.test(after);
			if (alone && !(word && /^\s*\(/.test(after))) {
				found.push(i);
				i += needle.length - 1;
				continue;
			}
		}
		if (expr[i] === '"') {
			quoted = !quoted;
		}
	}
	return found;
}

function replaceAll(expr: string, needle: string, by: string): string {
	let out = expr;
	for (const at of spots(expr, needle).reverse()) {
		out = out.slice(0, at) + by + out.slice(at + needle.length);
	}
	return out;
}

/** Where a named value is used, by field label. */
export function usesOf(model: Model, name: string): string[] {
	const labels = fields(model)
		.filter((field) => exprsOf(field).some((expr) => spots(expr, name).length))
		.map((field) => field.label);
	return [...new Set(labels)];
}

/** Gives a named value a new name everywhere it's used. */
export function renameValue(model: Model, from: string, to: string): void {
	if (!NAME.test(from) || !NAME.test(to) || from === to) {
		return;
	}
	for (const field of fields(model)) {
		mapField(field, (expr) => replaceAll(expr, from, to));
	}
}

const REPEATABLE =
	/(?:QUERY_COUNT|QUERY|BALANCE_OF)\("(?:[^"]|"")*"\)|(?<![\w.])\d{3,}(?:\.\d+)?(?![\w.])/g;

/** Calls and amounts that sit in two or more fields, most used first, with how many fields. */
export function repeats(model: Model): { expr: string; count: number }[] {
	const counts = new Map<string, number>();
	for (const field of fields(model)) {
		const seen = new Set<string>();
		for (const expr of exprsOf(field)) {
			for (const match of expr.matchAll(REPEATABLE)) {
				if (spots(expr, match[0]).length) {
					seen.add(match[0]);
				}
			}
		}
		for (const expr of seen) {
			counts.set(expr, (counts.get(expr) ?? 0) + 1);
		}
	}
	return [...counts]
		.filter(([, count]) => count >= 2)
		.map(([expr, count]) => ({ expr, count }))
		.sort((a, b) => b.count - a.count);
}

/** A free name for a repeated call or amount: `emergencyFund` for BALANCE_OF("Emergency Fund"). */
function nameFor(model: Model, expr: string): string {
	const arg = expr.match(/"((?:[^"]|"")*)"/)?.[1] ?? "";
	const words = arg.split(/[^A-Za-z0-9]+/).filter(Boolean);
	let base = words.length
		? words.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w.toLowerCase())).join("")
		: "amount";
	if (/^\d/.test(base)) {
		base = `n${base}`;
	}
	if (expr.startsWith("QUERY_COUNT")) {
		base += "Count";
	}
	const taken = new Set([...model.values.map((v) => v.name.trim()), ...DERIVED]);
	let name = base;
	for (let n = 2; taken.has(name); n++) {
		name = `${base}${n}`;
	}
	return name;
}

/** Names a repeated call or amount and puts the name in its place everywhere; gives the name. */
export function extract(model: Model, expr: string): string {
	const name = nameFor(model, expr);
	for (const field of fields(model)) {
		mapField(field, (e) => replaceAll(e, expr, name));
	}
	model.values.unshift({ name, expr });
	return name;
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
		return { label: pieces.join(" "), source: emptySource(), amount: readSlot(amount) };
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

function basicExpr(source: Omit<Basic, "kind"> & { kind: string }): string {
	if (source.kind === "accounts") {
		return source.accounts.map((name) => `BALANCE_OF(${quote(name)})`).join(" + ");
	}
	if (source.kind === "query") {
		const fn = source.count ? "QUERY_COUNT" : "QUERY";
		return source.query ? `${fn}(${quote(source.query)})` : "";
	}
	return "";
}

const divide = (a: string, b: string) => `IF((${b}) = 0, 0, (${a}) / (${b}))`;

/** A split part's amount, before its format. */
function partExpr(part: SplitPart, defs: Map<string, string>): string {
	if (part.source.kind === "custom") {
		const { expr, format } = part.amount;
		return expr.trim() && format !== "text" ? substitute(expr.trim(), defs) : "";
	}
	return basicExpr(part.source);
}

type Split = Extract<Part, { kind: "split" }>;
const splitOf = (model: Model) => model.parts.find((p): p is Split => p.kind === "split");

/** The value's formula from its source, before its modifier and format. */
function sourceExpr(model: Model, defs: Map<string, string>): string {
	const { source, slot } = model.value;
	if (source.kind === "custom") {
		return slot.expr.trim() && slot.format !== "text" ? substitute(slot.expr.trim(), defs) : "";
	}
	if (source.kind === "split" || source.kind === "share") {
		const amounts = (splitOf(model)?.parts ?? []).map((p) => partExpr(p, defs));
		if (!amounts.length || amounts.some((a) => !a)) {
			return "";
		}
		const total = amounts.map((a) => `(${a})`).join(" + ");
		const part = amounts[source.part];
		return source.kind === "split" ? total : part ? divide(part, total) : "";
	}
	const first = basicExpr(source);
	const other = source.combine === "none" ? "" : basicExpr(source.other);
	if (!first || !other) {
		return first;
	}
	return source.combine === "minus" ? `(${first}) - (${other})` : divide(first, other);
}

const monthStart = (month: string) =>
	`DATE(VALUE(LEFT(${month}, 4)), VALUE(MID(${month}, 6, 2)), 1)`;

/** The days of a query's period so far: up to today, or the whole period once it's over. */
function daysOf(query: string): string {
	const q = quote(query);
	const start = monthStart(`QUERY_EXTRACT_TIMEFRAME_START(${q})`);
	const end = `EOMONTH(${monthStart(`QUERY_EXTRACT_TIMEFRAME_END(${q})`)}, 0)`;
	return `(DAYS(MIN(TODAY(), ${end}), ${start}) + 1)`;
}

/** A source's figure as the value's modifier shows it; `query` sets the period for per day. */
function modified(
	model: Model,
	raw: string,
	query: string,
	target: string,
	defs: Map<string, string>,
): string {
	const { modifier } = model.value;
	if (modifier.kind === "perDay") {
		return query ? divide(raw, daysOf(query)) : "";
	}
	if (modifier.kind === "percent") {
		return target ? divide(raw, target) : "";
	}
	if (modifier.kind === "divide") {
		return modifier.divisor.trim() ? divide(raw, term(modifier.divisor, 1, defs)) : "";
	}
	return raw;
}

/** The value as the template formats it, as in `FORMATCURRENCY(x)`. */
function formatted(expr: string, slot: Slot): string {
	if (slot.format === "money") {
		return `FORMATCURRENCY(${expr})`;
	}
	if (slot.format === "number") {
		return slot.digits ? `FORMATNUMBER(${expr}, ${slot.digits})` : `FORMATNUMBER(${expr})`;
	}
	if (slot.format === "percent") {
		return `FIXED((${expr}) * 100, ${slot.digits || 0}) & "%"`;
	}
	return expr;
}

const formatSuffix = (slot: Slot) =>
	slot.format && slot.format !== "text"
		? ` | ${slot.format}${slot.digits ? ` ${slot.digits}` : ""}`
		: "";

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
	const { source, modifier } = model.value;
	const raw = sourceExpr(model, defs);
	const target = targetExpr(model, defs);
	const period = source.kind === "query" ? source.query : "";
	const value = raw && modified(model, raw, period, target, defs);
	// A value shown as a share of its target still measures progress in its own units.
	const measured = modifier.kind === "percent" ? raw : value;
	if (value) {
		defs.set("value", value);
	}
	if (target) {
		defs.set("target", target);
	}
	if (measured && target) {
		defs.set("remaining", `MAX((${target}) - (${measured}), 0)`);
		defs.set("progress", divide(measured, target));
	}
	const { compare } = model;
	if (value && source.kind === "query" && compare.query) {
		const other = basicExpr({ ...source, query: compare.query });
		const previous = modified(model, other, compare.query, target, defs);
		const scale = "(DAY(TODAY()) / DAY(EOMONTH(TODAY(), 0)))";
		if (previous) {
			defs.set("previous", compare.prorate ? `(${previous}) * ${scale}` : previous);
		}
	}
	const next = nextMilestone(model, defs);
	if (next) {
		defs.set("next", next);
	}
	const status = statusFormula(model, defs, (level) => quote(toneOf(level)));
	if (status) {
		defs.set("status", status);
	}
	return defs;
}

/** The first milestone past the value, from the first bar's ticks; empty once past them all. */
function nextMilestone(model: Model, defs: Map<string, string>): string | null {
	const value = defs.get("value");
	const bar = model.parts.find((p) => p.kind === "bar" && p.ticks.some((t) => t.at.trim()));
	if (!value || bar?.kind !== "bar") {
		return null;
	}
	const target = defs.get("target");
	const progress = bar.preset === "progress";
	if (progress && !target) {
		return null;
	}
	const at = (text: string) => {
		const n = term(text, 0, defs);
		return progress ? `(${n}) * (${target})` : n;
	};
	const ticks = bar.ticks
		.filter((t) => t.at.trim())
		.map((t) => ({ at: t.at, n: unitNumber(t.at) }));
	if (ticks.every((t) => t.n !== null)) {
		ticks.sort((a, b) => a.n! - b.n!);
	}
	return ticks.reduceRight(
		(rest, tick) => `IF((${value}) < ${at(tick.at)}, ${at(tick.at)}, ${rest})`,
		'""',
	);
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
		.map((p) => {
			const amount =
				p.source.kind === "custom"
					? writeSlot(p.amount, defs)
					: writeSlot({ ...p.amount, expr: basicExpr(p.source) }, new Map());
			return [fillBraces(p.label.trim(), defs), amount].filter(Boolean).join(" ");
		})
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
	if (badge?.mode === "previous") {
		const value = defs.get("value");
		const previous = defs.get("previous");
		const text = `{IF((${previous}) = 0, "", FIXED((${value}) / (${previous}) * 100, 0) & "% of last period")}`;
		return value && previous ? `badge: ${withTone(badge, text, defs)}` : null;
	}
	if (badge?.mode === "next") {
		const next = defs.get("next");
		const shown = formatted(`(${next})`, model.value.slot);
		const text = `{IF((${next}) = "", "Every milestone reached", "Next: " & ${shown})}`;
		return next ? `badge: ${withTone(badge, text, defs)}` : null;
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

function writeNote(note: Note, model: Model, defs: Map<string, string>): string {
	if (note.preset === "previous") {
		return defs.has("previous")
			? fillBraces(`{previous${formatSuffix(model.value.slot)}} last period`, defs)
			: "";
	}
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
	const plain = model.value.source.kind === "custom" && model.value.modifier.kind === "none";
	const value = plain
		? writeSlot(slot, defs)
		: writeSlot(
				{
					...slot,
					expr: defs.get("value") ?? "",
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
			.map((note) => writeNote(note, model, defs))
			.filter(Boolean)
			.map((note) => `note: ${note}`),
		...model.parts.map((part) => writePart(part, model, defs)),
	]
		.filter(Boolean)
		.join("\n");
}
