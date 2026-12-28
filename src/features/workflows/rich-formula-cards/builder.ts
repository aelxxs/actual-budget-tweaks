// No imports: scripts/formula-template.test.mjs loads this file on its own.

/*
 * The Builder's form, written to template text. Named values and ranges only live in the form,
 * so ABT keeps the form beside the formula it wrote; a template read back without it fills a
 * plainer form (no names, ranges of 0 to 1), or null when the form can't hold it.
 */

/** "formula" takes the color from `toneFormula`, which gives one of the color words. */
export type Tone = "" | "good" | "warn" | "bad" | "neutral" | "formula";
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
			fill: string;
			from: string;
			to: string;
			start: string;
			end: string;
			ticks: Tick[];
	  }
	| {
			kind: "meter";
			measure: string;
			from: string;
			to: string;
			better: "higher" | "lower";
			warn: string;
			bad: string;
	  }
	| { kind: "dots"; tone: Tone; toneFormula: string; filled: string; total: string }
	| { kind: "split"; parts: { label: string; amount: Slot }[] };

export type Badge =
	| { mode: "fixed"; text: string; tone: Tone; toneFormula: string }
	/** Text for each of the meter's bands; the meter picks one. */
	| { mode: "meter"; good: string; warn: string; bad: string };

export interface Note {
	slot: Slot;
	text: string;
}

export interface Model {
	values: Named[];
	icon: string;
	value: { slot: Slot; tone: Tone; toneFormula: string; suffix: string };
	badge: Badge | null;
	notes: Note[];
	parts: Part[];
}

const TONES = ["good", "warn", "bad", "neutral"];
const FORMATS = ["money", "number", "percent"];
const NUMBER = /^-?\d*\.?\d+$/;
export const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const emptySlot = (): Slot => ({ expr: "", format: "", digits: "" });

export function emptyModel(): Model {
	return {
		values: [],
		icon: "",
		value: { slot: emptySlot(), tone: "", toneFormula: "", suffix: "" },
		badge: null,
		notes: [],
		parts: [],
	};
}

export function emptyPart(kind: Part["kind"]): Part {
	if (kind === "bar") {
		return {
			kind,
			tone: "",
			toneFormula: "",
			fill: "",
			from: "",
			to: "",
			start: "",
			end: "",
			ticks: [],
		};
	}
	if (kind === "meter") {
		return { kind, measure: "", from: "0%", to: "100%", better: "higher", warn: "", bad: "" };
	}
	if (kind === "dots") {
		return { kind, tone: "", toneFormula: "", filled: "", total: "" };
	}
	return {
		kind,
		parts: [
			{ label: "", amount: emptySlot() },
			{ label: "", amount: emptySlot() },
		],
	};
}

export const meterBadge = (): Extract<Badge, { mode: "meter" }> => ({
	mode: "meter",
	good: "On track",
	warn: "Close",
	bad: "Behind",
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
		if (NAME.test(name) && value.expr.trim() && !defs.has(name)) {
			defs.set(name, substitute(value.expr.trim(), defs));
		}
	}
	return defs;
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
		return slot.expr.trim();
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

/** The part a line describes, or why the form can't show it. */
function readPart(key: string, text: string): Part | string {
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
		return { kind: "bar", tone, toneFormula, fill: value, from: "", to: "", start, end, ticks };
	}
	if (key === "meter") {
		const [measure, warn, bad = "", ...extra] = words(text).map(readNumber);
		if (measure == null || warn == null || bad === null || extra.length) {
			return "The meter needs a value and one or two thresholds, each a number or a single formula.";
		}
		// One threshold splits good from bad; two list warn then bad, rising when lower is better.
		if (bad === "") {
			return { kind: "meter", measure, from: "", to: "", better: "lower", warn: "", bad: warn };
		}
		if (warn === bad) {
			return { kind: "meter", measure, from: "", to: "", better: "higher", warn: "", bad };
		}
		const higher = Number(warn) > Number(bad);
		return {
			kind: "meter",
			measure,
			from: "",
			to: "",
			better: higher ? "higher" : "lower",
			warn,
			bad,
		};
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
		return { slot: emptySlot(), text };
	}
	const slot = readSlot(body.slice(0, end + 1));
	return slot.format === "text"
		? { slot: emptySlot(), text }
		: { slot, text: (bold ? after.slice(2) : after).trim() };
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
			model.value = { slot: readSlot(main), tone, toneFormula, suffix: suffix.join(" | ") };
		} else if (key === "badge") {
			const { tone, toneFormula, rest } = toned(text);
			model.badge = { mode: "fixed", text: rest, tone, toneFormula };
		} else if (key === "note") {
			model.notes.push(readNote(text));
		} else {
			const part = readPart(key, text);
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

function withTone(
	owner: { tone: Tone; toneFormula?: string },
	text: string,
	defs: Map<string, string>,
): string {
	if (owner.tone !== "formula") {
		return owner.tone ? `${owner.tone} ${text}` : text;
	}
	const formula = owner.toneFormula?.trim();
	return formula ? `{${substitute(formula, defs)}} ${text}` : text;
}
const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;

type Meter = Extract<Part, { kind: "meter" }>;

/** A meter has a value and a threshold before it draws. */
const complete = (meter: Meter) =>
	!!meter.measure.trim() && (!!meter.warn.trim() || !!meter.bad.trim());

function writePart(part: Part, defs: Map<string, string>): string | null {
	if (part.kind === "bar") {
		if (!part.fill.trim()) {
			return null;
		}
		const labels = [
			part.start.trim(),
			...part.ticks
				.filter((tick) => tick.text.trim() && tick.at.trim())
				.map(
					(tick) =>
						`${tick.text.trim()}@${writeNumber(fraction(tick.at, part.from, part.to, defs))}`,
				),
			part.end.trim(),
		].filter(Boolean);
		const fill = writeNumber(fraction(part.fill, part.from, part.to, defs));
		return `bar: ${withTone(part, [fill, ...labels].join(" | "), defs)}`;
	}
	if (part.kind === "meter") {
		if (!complete(part)) {
			return null;
		}
		const at = (text: string) => writeNumber(fraction(text, part.from, part.to, defs));
		const higher = part.better === "higher";
		const measure = at(part.measure);
		// The text lists warn then bad, falling when higher is better. A missing one becomes the
		// far end, or for bad alone the same value twice, so the direction still reads.
		if (!part.bad.trim()) {
			return `meter: ${measure} ${at(part.warn)} ${higher ? "0" : "1"}`;
		}
		if (!part.warn.trim()) {
			return `meter: ${measure} ${at(part.bad)}${higher ? ` ${at(part.bad)}` : ""}`;
		}
		return `meter: ${measure} ${at(part.warn)} ${at(part.bad)}`;
	}
	if (part.kind === "dots") {
		const filled = writeNumber(part.filled.trim() ? substitute(part.filled.trim(), defs) : "");
		const total = writeNumber(part.total.trim() ? substitute(part.total.trim(), defs) : "");
		return filled && total ? `dots: ${withTone(part, `${filled} ${total}`, defs)}` : null;
	}
	const parts = part.parts
		.map((p) => [p.label.trim(), writeSlot(p.amount, defs)].filter(Boolean).join(" "))
		.filter(Boolean);
	return parts.length >= 2 ? `split: ${parts.join(" | ")}` : null;
}

/** The badge's text for each band, picked by the same thresholds the meter draws. */
function meterBadgeLine(
	badge: Extract<Badge, { mode: "meter" }>,
	meter: Meter,
	defs: Map<string, string>,
): string | null {
	const value = term(meter.measure, 0, defs);
	const higher = meter.better === "higher";
	const past = (threshold: string) =>
		higher ? `${value} < ${term(threshold, 0, defs)}` : `${value} >= ${term(threshold, 0, defs)}`;
	const choice = (tone: string, text: string) => quote(`${tone} ${text.trim() || "\u2013"}`);
	let formula = choice("good", badge.good);
	if (meter.warn.trim()) {
		formula = `IF(${past(meter.warn)}, ${choice("warn", badge.warn)}, ${formula})`;
	}
	if (meter.bad.trim()) {
		formula = `IF(${past(meter.bad)}, ${choice("bad", badge.bad)}, ${formula})`;
	}
	return `badge: {${formula}}`;
}

/** The template a form writes; empty fields and unfinished parts leave their line out. */
export function writeModel(model: Model): string {
	const defs = definitions(model.values);
	const value = writeSlot(model.value.slot, defs);
	const suffix = model.value.suffix.trim();
	const meter = model.parts.find((p): p is Meter => p.kind === "meter" && complete(p));
	const badge = model.badge;
	let badgeLine: string | null = null;
	if (badge?.mode === "fixed" && badge.text.trim()) {
		badgeLine = `badge: ${withTone(badge, badge.text.trim(), defs)}`;
	} else if (badge?.mode === "meter" && meter) {
		badgeLine = meterBadgeLine(badge, meter, defs);
	}
	return [
		model.icon.trim() && `icon: ${model.icon.trim()}`,
		value && `value: ${withTone(model.value, suffix ? `${value} | ${suffix}` : value, defs)}`,
		badgeLine,
		...model.notes
			.map((note) => [writeSlot(note.slot, defs), note.text.trim()].filter(Boolean).join(" "))
			.filter(Boolean)
			.map((note) => `note: ${note}`),
		...model.parts.map((part) => writePart(part, defs)),
	]
		.filter(Boolean)
		.join("\n");
}
