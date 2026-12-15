/**
 * Parses a number typed with either decimal mark. A single comma or dot is the decimal mark unless
 * exactly three digits follow it, where `decimal`, the budget's own mark, settles it. Null if it
 * isn't a number of zero or more.
 */
export function parseDecimal(text: string, decimal: "." | ","): number | null {
	const cleaned = text.replace(/[\s'’]/g, "");
	if (!/^\d*(?:[.,]\d*)*$/.test(cleaned) || !/\d/.test(cleaned)) {
		return null;
	}
	const marks = cleaned.match(/[.,]/g) ?? [];
	let mark: string | null = null;
	if (marks.length === 1) {
		const [whole, rest] = cleaned.split(/[.,]/);
		const couldGroup = rest.length === 3 && /^[1-9]\d{0,2}$/.test(whole);
		mark = couldGroup && marks[0] !== decimal ? null : marks[0];
	} else if (new Set(marks).size > 1) {
		// Both are used: the last one is the decimal mark, and can only appear once.
		mark = marks[marks.length - 1];
		if (marks.filter((m) => m === mark).length > 1) {
			return null;
		}
	}
	const [whole, fraction = ""] = mark ? cleaned.split(mark) : [cleaned];
	// What's left can only group thousands (or, the Indian way, hundreds).
	if (/[.,]/.test(whole) && !/^\d{1,3}(?:[.,]\d{2,3})*$/.test(whole)) {
		return null;
	}
	const value = Number(`${whole.replace(/[.,]/g, "") || "0"}.${fraction || "0"}`);
	return Number.isFinite(value) ? value : null;
}

/** A number as plain editable text, without grouping or rounding noise. */
export function toInput(value: number, decimal: "." | ","): string {
	const text = value.toFixed(8).replace(/\.?0+$/, "");
	return decimal === "," ? text.replace(".", ",") : text;
}
