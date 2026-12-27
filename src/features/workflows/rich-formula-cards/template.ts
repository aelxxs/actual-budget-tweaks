// No imports: scripts/formula-template.test.mjs loads this file on its own.

/*
 * A template is the card's text with formulas in {braces}, as in `value: {QUERY("spend") | money}`.
 * It compiles to the `"…" & … & CHAR(10) & …` formula Actual evaluates, and back.
 */

export type Compiled = { formula: string; error: null } | { formula: null; error: string };

const FORMATS = ["money", "number", "percent"] as const;
type Format = (typeof FORMATS)[number];

/** Splits `text` at each top-level `separator`, skipping those inside strings and brackets. */
function splitTop(text: string, separator: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let quoted = false;
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (c === '"') {
			quoted = !quoted;
		} else if (quoted) {
			continue;
		} else if ("({[".includes(c)) {
			depth++;
		} else if (")}]".includes(c)) {
			depth--;
		} else if (depth === 0 && text.startsWith(separator, i)) {
			parts.push(text.slice(start, i));
			start = i + separator.length;
			i += separator.length - 1;
		}
	}
	parts.push(text.slice(start));
	return parts;
}

/** The inside of `(…)` when the brackets wrap the whole text. */
function unwrap(text: string): string | null {
	if (!text.startsWith("(") || !text.endsWith(")")) {
		return null;
	}
	let depth = 0;
	let quoted = false;
	for (let i = 0; i < text.length - 1; i++) {
		const c = text[i];
		if (c === '"') {
			quoted = !quoted;
		} else if (!quoted && c === "(") {
			depth++;
		} else if (!quoted && c === ")" && --depth === 0) {
			return null;
		}
	}
	return text.slice(1, -1);
}

/** A call's arguments when the whole text is `name(…)`. */
function callArgs(text: string, name: string): string[] | null {
	if (!text.toUpperCase().startsWith(`${name}(`)) {
		return null;
	}
	const inner = unwrap(text.slice(name.length));
	return inner === null ? null : splitTop(inner, ",").map((arg) => arg.trim());
}

// `&` binds tighter than a comparison, so `{a = b}` needs brackets to stay one value.
const hasComparison = (expr: string) => ["=", "<", ">"].some((op) => splitTop(expr, op).length > 1);

const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;

function compileExpr(source: string): string {
	const [expr, ...filters] = splitTop(source, "|").map((part) => part.trim());
	if (!expr) {
		throw new Error("A pair of braces is empty.");
	}
	if (filters.length > 1) {
		throw new Error(`Only one format goes after a formula: {${source.trim()}}`);
	}
	if (!filters.length) {
		return hasComparison(expr) ? `(${expr})` : expr;
	}
	const [name, digits, ...extra] = filters[0].split(/\s+/);
	if (!FORMATS.includes(name as Format) || extra.length || (digits && !/^\d$/.test(digits))) {
		throw new Error(`Unknown format "${filters[0]}". Use money, number or percent.`);
	}
	if (name === "money") {
		return `FORMATCURRENCY(${expr})`;
	}
	if (name === "number") {
		return digits ? `FORMATNUMBER(${expr}, ${digits})` : `FORMATNUMBER(${expr})`;
	}
	return `FIXED((${expr}) * 100, ${digits ?? 0}) & "%"`;
}

/** Turns a template into a formula, or says why it can't. */
export function compileTemplate(template: string): Compiled {
	const parts: string[] = [];
	let text = "";
	const flush = () => {
		text.split("\n").forEach((line, i) => {
			if (i > 0) {
				parts.push("CHAR(10)");
			}
			if (line) {
				parts.push(quote(line));
			}
		});
		text = "";
	};
	const source = template.replace(/\r\n?/g, "\n").replace(/\s+$/, "");
	try {
		for (let i = 0; i < source.length; i++) {
			if (source[i] === "}") {
				throw new Error("A } has no { before it.");
			}
			if (source[i] !== "{") {
				text += source[i];
				continue;
			}
			const end = closing(source, i);
			if (end < 0) {
				throw new Error("A { is never closed.");
			}
			flush();
			parts.push(compileExpr(source.slice(i + 1, end)));
			i = end;
		}
		flush();
	} catch (error) {
		return { formula: null, error: (error as Error).message };
	}
	return { formula: `=${parts.join(" & ") || '""'}`, error: null };
}

/** The index of the } that closes the { at `open`, past strings and nested braces. */
function closing(text: string, open: number): number {
	let depth = 0;
	let quoted = false;
	for (let i = open; i < text.length; i++) {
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

const STRING = /^"((?:[^"]|"")*)"$/;
const DIGITS = /^\d$/;

/** Reads a formula back into a template; null when it isn't a formula. */
export function decompileFormula(formula: string): string | null {
	const source = formula.trim();
	if (!source.startsWith("=")) {
		return null;
	}
	const parts = splitTop(source.slice(1), "&").map((part) => part.trim());
	let out = "";
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i];
		const string = part.match(STRING);
		if (string) {
			out += string[1].replaceAll('""', '"').replace(/[{}]/g, (brace) => `{"${brace}"}`);
			continue;
		}
		if (/^CHAR\(\s*10\s*\)$/i.test(part)) {
			out += "\n";
			continue;
		}
		const money = callArgs(part, "FORMATCURRENCY");
		if (money?.length === 1) {
			out += `{${money[0]} | money}`;
			continue;
		}
		const number = callArgs(part, "FORMATNUMBER");
		if (number && (number.length === 1 || (number.length === 2 && DIGITS.test(number[1])))) {
			out += `{${number[0]} | number${number[1] ? ` ${number[1]}` : ""}}`;
			continue;
		}
		const fixed = callArgs(part, "FIXED");
		const percent = fixed?.[0].match(/^\((.*)\)\s*\*\s*100$/);
		if (fixed?.length === 2 && percent && DIGITS.test(fixed[1]) && parts[i + 1] === '"%"') {
			out += `{${percent[1]} | percent${fixed[1] === "0" ? "" : ` ${fixed[1]}`}}`;
			i++;
			continue;
		}
		const inner = unwrap(part);
		out += `{${inner !== null && hasComparison(inner) ? inner : part}}`;
	}
	return out;
}
