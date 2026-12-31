import { defineSetting } from "@features/types";
import { watchDom } from "@lib/dom/dom-watcher";
import { Page, matchesPage } from "@lib/actual/pages";
import {
	ROW,
	SPLIT_ACCOUNT_SPACER,
	SPLIT_DATE_SPACER,
	TRANSACTION_HEADER,
	TRANSACTION_TABLE,
	byTestId,
} from "@lib/actual-dom";
import { RESET_BUTTON_ID, RESIZE_HANDLE_CLASS } from "./resizable-transaction-columns";

const ROOT_ATTR = "data-abt-fit-cols";
/** Columns sized to their widest value; the header's test id names each. */
const FIT_COLUMNS = [
	"date",
	"account",
	"payee",
	"group",
	"category",
	"payment",
	"deposit",
	"balance",
] as const;
type FitColumn = (typeof FIT_COLUMNS)[number];
/** Short values that read wrong cut off; when the window is too narrow, the text columns give way instead. */
const RIGID_COLUMNS = new Set<FitColumn>(["date", "payment", "deposit", "balance"]);
/** Rows name the amount cells differently from the header. */
const ROW_ALIASES: Record<string, FitColumn> = { debit: "payment", credit: "deposit" };
const FILL_COLUMN = "notes";
/** How far a text column may shrink when the window is too narrow for every value. */
const SHRINK_FLOOR = 48;
const FILL_MIN = 80;
const ICON_MAX = 24;

/** The widest value seen per column on this table; it only grows, so scrolling never jiggles it. */
let widths = new Map<FitColumn, number>();
/**
 * A new table's widths, held back until its transactions have rendered, so switching accounts
 * keeps the last account's columns instead of flashing an empty table's.
 */
let pending: Map<FitColumn, number> | null = null;
let header: HTMLElement | null = null;
let path = "";
/** Rows already measured, with what they held then; virtualized rows are reused with new text. */
let measured = new WeakMap<Element, string>();

const cellSelector = `:root[${ROOT_ATTR}] :is(${TRANSACTION_HEADER}, ${TRANSACTION_TABLE} ${ROW}) >`;

function columnOf(testId: string | undefined): FitColumn | undefined {
	if (!testId) {
		return undefined;
	}
	return ROW_ALIASES[testId] ?? FIT_COLUMNS.find((column) => column === testId);
}

function horizontalChrome(el: Element): number {
	const style = getComputedStyle(el);
	return (
		parseFloat(style.paddingLeft) +
		parseFloat(style.paddingRight) +
		parseFloat(style.borderLeftWidth) +
		parseFloat(style.borderRightWidth)
	);
}

/**
 * The width a cell needs to show its content whole: its text and icons as laid out (an ellipsis
 * only clips the paint, so the text keeps its full width), plus the padding around them.
 */
function neededWidth(cell: HTMLElement): number {
	if (cell.querySelector("input, textarea")) {
		return 0;
	}
	const range = document.createRange();
	let left = Infinity;
	let right = -Infinity;
	let first: Node | null = null;
	const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		let rect: DOMRect;
		// Small childless elements too, such as the dot Category colors puts before a name; larger
		// ones are placeholders.
		const leaf =
			node instanceof SVGSVGElement ||
			node instanceof HTMLImageElement ||
			(node instanceof HTMLElement &&
				node.childNodes.length === 0 &&
				node.getBoundingClientRect().width <= ICON_MAX);
		if (leaf) {
			rect = (node as Element).getBoundingClientRect();
		} else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
			range.selectNodeContents(node);
			rect = range.getBoundingClientRect();
		} else {
			continue;
		}
		if (rect.width === 0) {
			continue;
		}
		first ??= node;
		left = Math.min(left, rect.left);
		right = Math.max(right, rect.right);
	}
	if (!first) {
		return 0;
	}
	let chrome = 0;
	for (let el = first.parentElement; el && cell.contains(el); el = el.parentElement) {
		chrome += horizontalChrome(el);
	}
	// A pixel spare, so rounding never brings the ellipsis back.
	return Math.ceil(right - left + chrome) + 1;
}

/** Widens `into` to fit the row; returns whether the row had any value to measure. */
function measureRow(row: Element, into: Map<FitColumn, number>, grown: Set<FitColumn>): boolean {
	let found = false;
	for (const cell of row.children) {
		const column = columnOf((cell as HTMLElement).dataset.testid);
		if (!column) {
			continue;
		}
		const width = neededWidth(cell as HTMLElement);
		found ||= width > 0;
		if (width > (into.get(column) ?? 0)) {
			into.set(column, width);
			grown.add(column);
		}
	}
	return found;
}

function clearWidths(): void {
	const root = document.documentElement;
	for (const column of widths.keys()) {
		root.style.removeProperty(`--abt-fit-${column}`);
	}
	widths = new Map();
	pending = null;
	measured = new WeakMap();
}

function onDom(): void {
	if (!matchesPage(Page.Accounts)) {
		return;
	}
	const found = document.querySelector<HTMLElement>(TRANSACTION_HEADER);
	if (!found) {
		return;
	}
	if (found !== header || location.pathname !== path) {
		header = found;
		path = location.pathname;
		pending = new Map();
		measured = new WeakMap();
	}

	const into = pending ?? widths;
	const grown = new Set<FitColumn>();
	let sawTransaction = false;
	for (const row of [found, ...document.querySelectorAll(`${TRANSACTION_TABLE} ${ROW}`)]) {
		// Elements counted too: a dot or icon another tweak adds changes no text.
		const text = `${row.getElementsByTagName("*").length}|${row.textContent ?? ""}`;
		if (measured.get(row) === text) {
			continue;
		}
		measured.set(row, text);
		const hasValues = measureRow(row, into, grown);
		sawTransaction ||= hasValues && row !== found;
	}

	const root = document.documentElement;
	if (pending) {
		// With nothing shown yet there's nothing to keep, so the header alone sizes the columns.
		if (!sawTransaction && widths.size > 0) {
			return;
		}
		for (const column of widths.keys()) {
			if (!pending.has(column)) {
				root.style.removeProperty(`--abt-fit-${column}`);
			}
		}
		widths = pending;
		pending = null;
		grown.clear();
		widths.forEach((_, column) => grown.add(column));
	}
	for (const column of grown) {
		root.style.setProperty(`--abt-fit-${column}`, `${widths.get(column)}px`);
	}
}

/**
 * A split's child rows start with unnamed spacers standing in for Date and Account; they keep the
 * same sizes so the children's cells line up under the header's.
 */
const SPLIT_SPACERS: Partial<Record<FitColumn, string>> = {
	date: SPLIT_DATE_SPACER,
	account: SPLIT_ACCOUNT_SPACER,
};

const fitColumnCss = (column: FitColumn) => {
	const cells = [column, ...Object.keys(ROW_ALIASES).filter((id) => ROW_ALIASES[id] === column)];
	const selectors = cells.map((id) => `${cellSelector} ${byTestId(id)}`);
	const spacer = SPLIT_SPACERS[column];
	if (spacer) {
		selectors.push(`:root[${ROOT_ATTR}] ${TRANSACTION_TABLE} ${ROW} > ${spacer}`);
	}
	const width = `var(--abt-fit-${column})`;
	const rigid = RIGID_COLUMNS.has(column);
	return `
		${selectors.join(",\n\t\t")} {
			width: ${width} !important;
			min-width: ${rigid ? width : `min(${width}, ${SHRINK_FLOOR}px)`} !important;
			max-width: none !important;
			flex: 0 ${rigid ? 0 : 1} ${width} !important;
		}`;
};

export const fitTransactionColumns = defineSetting({
	type: "checkbox",
	label: "Fit columns to content",
	description:
		"Sizes each transaction column to its longest value, and gives Notes the space left over.",
	group: "Transactions",
	icon: "minimize",
	context: {
		key: "fit-transaction-columns",
		defaultValue: false,
	},
	css: () => `
		${FIT_COLUMNS.map(fitColumnCss).join("\n")}
		${cellSelector} ${byTestId(FILL_COLUMN)} {
			width: auto !important;
			min-width: ${FILL_MIN}px !important;
			max-width: none !important;
			flex: 1 1 0px !important;
		}
		/* Fitted widths win over dragged ones, so the resize handles would do nothing. */
		:root[${ROOT_ATTR}] .${RESIZE_HANDLE_CLASS},
		:root[${ROOT_ATTR}] #${RESET_BUTTON_ID} {
			display: none !important;
		}
	`,
	init: () => {
		const root = document.documentElement;
		root.setAttribute(ROOT_ATTR, "");
		const stop = watchDom(onDom);
		return () => {
			stop();
			clearWidths();
			header = null;
			path = "";
			root.removeAttribute(ROOT_ATTR);
		};
	},
});
