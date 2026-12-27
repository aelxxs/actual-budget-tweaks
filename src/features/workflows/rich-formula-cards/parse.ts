// No imports: scripts/formula-card.test.mjs loads this file on its own.

export type Tone = "good" | "warn" | "bad" | "neutral";

export interface Label {
	text: string;
	/** 0–1 along the bar, with a tick; null for the bar's start or end. */
	at: number | null;
}

export type Indicator =
	| { kind: "bar"; tone: Tone | null; fraction: number; labels: Label[] }
	| { kind: "meter"; fraction: number; thresholds: number[]; lowerIsBetter: boolean }
	| { kind: "dots"; tone: Tone | null; filled: number; total: number }
	| { kind: "split"; parts: { label: string; amount: string; value: number }[] };

export interface RichCard {
	value: { tone: Tone | null; text: string; suffix: string } | null;
	notes: string[];
	badge: { tone: Tone | null; text: string } | null;
	icon: string | null;
	indicators: Indicator[];
}

const KEY = /^(value|note|badge|icon|bar|meter|dots|split):\s*(.*)$/;
const TONES: Record<string, Tone> = {
	good: "good",
	warn: "warn",
	bad: "bad",
	neutral: "neutral",
};
const MAX_DOTS = 31;

/** Splits off a leading tone word, as in `badge: warn Over pace`. */
function toned(text: string): { tone: Tone | null; rest: string } {
	const match = text.match(/^(\w+)\s+(.*)$/);
	const tone = match ? TONES[match[1].toLowerCase()] : undefined;
	return tone && match ? { tone, rest: match[2] } : { tone: null, rest: text };
}

function fields(text: string): string[] {
	return text.split("|").map((part) => part.trim());
}

/** A list of numbers, apart by pipes or spaces: `0.09 | 0.1 | 0.3` or `0.09 0.1 0.3`. */
function numbers(text: string): number[] {
	return text
		.split(/[|\s]+/)
		.filter(Boolean)
		.map(number);
}

function number(text: string): number {
	return Number(text.trim().replace(",", "."));
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** An amount as shown, in any grouping style: `$2,380.28`, `2.380,28 €`, `-1 234`. */
export function amountOf(text: string): number {
	const negative = /^[^\d]*[−-]/.test(text);
	const bare = text.replace(/[^\d.,]/g, "");
	const separators = new Set(bare.match(/[.,]/g));
	const last = Math.max(bare.lastIndexOf("."), bare.lastIndexOf(","));
	const single = separators.size === 1 && bare.indexOf(bare[last]) === last;
	// With both marks the last is the decimal point; a lone one is, unless three digits follow it.
	const decimal = separators.size === 2 || (single && bare.length - last - 1 !== 3);
	const whole = (decimal ? bare.slice(0, last) : bare).replace(/[.,]/g, "");
	const value = Number(decimal ? `${whole}.${bare.slice(last + 1)}` : whole);
	return bare && Number.isFinite(value) ? (negative ? -value : value) : NaN;
}

function indicator(key: string, text: string): Indicator | null {
	if (key === "bar") {
		const { tone, rest } = toned(text);
		// The fraction ends at a space or a pipe; labels after it are apart by pipes, as they hold spaces.
		const [, first = "", after = ""] = rest.match(/^([^\s|]+)\s*\|?\s*(.*)$/) ?? [];
		const labels = after ? fields(after) : [];
		const fraction = number(first);
		if (!Number.isFinite(fraction)) {
			return null;
		}
		return {
			kind: "bar",
			tone,
			fraction: clamp(fraction),
			labels: labels.filter(Boolean).map((label) => {
				const at = label.match(/^(.*)@\s*([\d.,]+)$/);
				return at ? { text: at[1].trim(), at: clamp(number(at[2])) } : { text: label, at: null };
			}),
		};
	}
	if (key === "meter") {
		const [fraction, ...thresholds] = numbers(text);
		if (
			!Number.isFinite(fraction) ||
			!thresholds.length ||
			thresholds.some((n) => !Number.isFinite(n))
		) {
			return null;
		}
		return {
			kind: "meter",
			fraction: clamp(fraction),
			thresholds: [...thresholds].map(clamp).sort((a, b) => a - b),
			// Two equal thresholds are a good/bad split where higher is better.
			lowerIsBetter: thresholds.length < 2 || thresholds[0] < thresholds[thresholds.length - 1],
		};
	}
	if (key === "dots") {
		const { tone, rest } = toned(text);
		const [filled, total] = numbers(rest);
		if (!Number.isFinite(filled) || !Number.isFinite(total) || total < 1 || total > MAX_DOTS) {
			return null;
		}
		return {
			kind: "dots",
			tone,
			filled: Math.round(Math.min(total, Math.max(0, filled))),
			total: Math.round(total),
		};
	}
	const parts = fields(text)
		.filter(Boolean)
		.map((part) => {
			// The amount is the last word with a digit in it, so labels may hold spaces.
			const match = part.match(/^(.*?)\s+(\S*\d\S*)$/);
			return match
				? { label: match[1], amount: match[2], value: Math.abs(amountOf(match[2])) }
				: null;
		});
	if (parts.length < 2 || parts.some((part) => !part || !Number.isFinite(part.value))) {
		return null;
	}
	return { kind: "split", parts: parts as { label: string; amount: string; value: number }[] };
}

/**
 * Reads a formula result written as `key: value` lines. Anything else, including a line with
 * an unknown key, returns null, so plain and multiline formulas keep Actual's own look.
 */
export function parseCard(result: string): RichCard | null {
	const lines = result
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	if (!lines.length) {
		return null;
	}
	const card: RichCard = { value: null, notes: [], badge: null, icon: null, indicators: [] };
	for (const line of lines) {
		const match = line.match(KEY);
		if (!match) {
			return null;
		}
		const [, key, text] = match;
		if (key === "value") {
			const { tone, rest } = toned(text);
			const [main, ...suffix] = fields(rest);
			card.value = { tone, text: main, suffix: suffix.join(" | ") };
		} else if (key === "note") {
			card.notes.push(text);
		} else if (key === "badge") {
			const { tone, rest } = toned(text);
			card.badge = { tone, text: rest };
		} else if (key === "icon") {
			card.icon = text.trim().toLowerCase() || null;
		} else {
			const parsed = indicator(key, text);
			if (!parsed) {
				return null;
			}
			card.indicators.push(parsed);
		}
	}
	return card;
}

/** The band a meter's value falls in, which also colours the value and badge when they name no tone. */
export function meterTone(meter: Extract<Indicator, { kind: "meter" }>): Tone {
	const band = meter.thresholds.filter((t) => meter.fraction >= t).length;
	const tones: Tone[] = meter.thresholds.length === 1 ? ["good", "bad"] : ["good", "warn", "bad"];
	const ordered = meter.lowerIsBetter ? tones : [...tones].reverse();
	return ordered[Math.min(band, ordered.length - 1)];
}

const AMOUNT = /[^\s\d]*\d[\d.,'\u00a0\u202f]*[^\s]*/g;

/** Money, as privacy mode hides it: a currency sign or a grouped or decimal number, not a count or a percent. */
export function isAmount(text: string): boolean {
	return (
		/\d/.test(text) &&
		!/%$/.test(text) &&
		(/\p{Sc}/u.test(text) || /\d[.,'\u00a0\u202f]\d/.test(text))
	);
}

/** Splits text into its amounts, which privacy mode hides, and the words between. */
function amounts(text: string, strong: boolean): NotePart[] {
	const parts: NotePart[] = [];
	let at = 0;
	for (const match of text.matchAll(AMOUNT)) {
		const word = match[0].replace(/[.,;:]$/, "");
		if (!isAmount(word)) {
			continue;
		}
		parts.push({ text: text.slice(at, match.index), strong, amount: false });
		parts.push({ text: word, strong, amount: true });
		at = match.index + word.length;
	}
	parts.push({ text: text.slice(at), strong, amount: false });
	return parts.filter((part) => part.text);
}

export interface NotePart {
	text: string;
	strong: boolean;
	amount: boolean;
}

/** Splits a note into its parts: the stressed one is `**marked**`, or else its first number. */
export function noteParts(note: string): NotePart[] {
	if (note.includes("**")) {
		return note.split("**").flatMap((text, i) => amounts(text, i % 2 === 1));
	}
	const match = note.match(new RegExp(AMOUNT.source));
	if (!match || match.index === undefined) {
		return amounts(note, false);
	}
	const end = match.index + match[0].replace(/[.,;:]$/, "").length;
	return [
		...amounts(note.slice(0, match.index), false),
		{
			text: note.slice(match.index, end),
			strong: true,
			amount: isAmount(note.slice(match.index, end)),
		},
		...amounts(note.slice(end), false),
	];
}

/** The tone a card's value takes: its own, or else its meter's band. */
export function cardTone(card: RichCard): Tone | null {
	const meter = card.indicators.find((i) => i.kind === "meter");
	return card.value?.tone ?? (meter ? meterTone(meter) : null);
}
