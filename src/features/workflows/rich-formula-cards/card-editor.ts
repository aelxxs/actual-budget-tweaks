import { CODE_EDITOR, CODE_EDITOR_CONTENT, CODE_EDITOR_GUTTERS, MAIN } from "@lib/actual-dom";
import { getCurrentPath } from "@lib/dom/route-watcher";
import { watchDom } from "@lib/dom/dom-watcher";
import { type Mounted, mountToNodeWithReturn } from "@lib/dom/svelte";
import { formulaPage } from "./page.svelte";
import CardEditor from "./CardEditor.svelte";

const HIDDEN_ATTR = "data-abt-formula-hidden";
const PANEL_ATTR = "data-abt-formula-builder";
const GROWS_ATTR = "data-abt-formula-grows";
const COLUMN_ATTR = "data-abt-formula-column";
const ROW_ATTR = "data-abt-formula-row";
const STACK_ATTR = "data-abt-formula-stack";
const PINNED_ATTR = "data-abt-formula-pinned";
const QUERIES_ATTR = "data-abt-formula-queries";
/** Actual's top bar, which stays at the top of the page as it scrolls. */
const TOP_BAR = "[data-abt-header]";

/** A saved formula card's id, from its page; a new one, at /reports/formula, has nowhere to save. */
const cardId = () => getCurrentPath().match(/\/reports\/formula\/([^/?#]+)/)?.[1] ?? null;

const QUERY_TITLE = /^QUERY\("((?:[^"]|"")*)"\)$/;

/** The names in the Query Definitions list, which titles each query as `QUERY("name")`. */
function queryNames(): string[] {
	const names = new Set<string>();
	for (const span of document.querySelectorAll<HTMLElement>(`${MAIN} span`)) {
		const match = span.childElementCount ? null : span.textContent?.trim().match(QUERY_TITLE);
		if (match && !span.closest(CODE_EDITOR)) {
			names.add(match[1].replaceAll('""', '"'));
		}
	}
	return [...names];
}

/** The card's own formula editor; the colour formula's has no line numbers. */
function formulaEditor(): HTMLElement | undefined {
	return [...document.querySelectorAll<HTMLElement>(CODE_EDITOR)].find((editor) =>
		editor.querySelector(CODE_EDITOR_GUTTERS),
	);
}

export const CARD_EDITOR_CSS = `
	[${HIDDEN_ATTR}] {
		display: none !important;
	}
	/* Actual's editor area takes the page's leftover height and clips; it grows with its text instead. */
	[${GROWS_ATTR}] {
		flex: none !important;
		overflow: visible !important;
	}
	[${GROWS_ATTR}] ${CODE_EDITOR} {
		min-height: 120px; /* raw: about Actual's own editor height */
	}
	/* The column grows with its fields so the page scrolls, title and all, under the pinned result. */
	[${COLUMN_ATTR}] {
		align-self: flex-start !important;
		min-width: 0;
	}
	[${COLUMN_ATTR}] > * {
		flex-shrink: 0 !important;
	}
	/* The row holding both columns grows with them, so the query list has room to stick in. */
	[${ROW_ATTR}] {
		flex: none !important;
		height: auto !important;
	}
	/* The page's title and Save button above the row keep their height too. */
	[${STACK_ATTR}] > * {
		flex-shrink: 0 !important;
	}
	/* Stays in view under the top bar beside the Builder; a long list scrolls on its own. */
	[${QUERIES_ATTR}] {
		flex: 0 0 clamp(340px, 38%, 480px); /* raw: about Actual's own width for the list */
		align-self: flex-start !important;
		position: sticky;
		top: var(--abt-formula-pin-top, 0px);
		max-height: calc(100vh - var(--abt-formula-pin-top, 0px));
		overflow-y: auto !important;
	}
	/* The result stays in view, under the top bar, while the Builder's fields scroll under it. */
	[${PINNED_ATTR}] {
		position: sticky;
		top: var(--abt-formula-pin-top, 0px);
		z-index: 3;
		background: var(--color-pageBackground);
	}
`;

/** The page's left column, the first ancestor laid out in a row beside the query list. */
function pageColumn(holder: HTMLElement): HTMLElement | null {
	for (let node = holder.parentElement; node?.parentElement; node = node.parentElement) {
		const row = getComputedStyle(node.parentElement);
		if (row.display === "flex" && row.flexDirection === "row" && node.nextElementSibling) {
			return node;
		}
	}
	return null;
}

/** Adds the Builder above a saved formula card's own editor. */
export function startCardEditor(): () => void {
	let open: {
		editor: HTMLElement;
		holder: HTMLElement;
		result: HTMLElement | null;
		column: HTMLElement | null;
		queries: HTMLElement | null;
		panel: Mounted;
	} | null = null;

	const close = () => {
		open?.panel.destroy();
		open?.result?.removeAttribute(PINNED_ATTR);
		open?.result?.style.removeProperty("--abt-formula-pin-top");
		open?.queries?.removeAttribute(QUERIES_ATTR);
		open?.queries?.style.removeProperty("--abt-formula-pin-top");
		open?.holder.removeAttribute(HIDDEN_ATTR);
		open?.holder.parentElement?.removeAttribute(GROWS_ATTR);
		open?.column?.removeAttribute(COLUMN_ATTR);
		open?.column?.parentElement?.removeAttribute(ROW_ATTR);
		open?.column?.parentElement?.parentElement?.removeAttribute(STACK_ATTR);
		open = null;
	};

	const stop = watchDom(() => {
		const widgetId = cardId();
		const editor = widgetId ? formulaEditor() : undefined;
		if (open && (open.editor !== editor || !open.panel.node.isConnected)) {
			close();
		}
		if (open) {
			const queries = queryNames();
			if (queries.join("\u0000") !== formulaPage.queries.join("\u0000")) {
				formulaPage.queries = queries;
			}
			return;
		}
		const content = editor?.querySelector<HTMLElement>(CODE_EDITOR_CONTENT);
		const holder = editor?.parentElement;
		if (!widgetId || !editor || !content || !holder) {
			return;
		}
		const column = pageColumn(holder);
		const result = (holder.parentElement?.previousElementSibling as HTMLElement | null) ?? null;
		// Beside the column, Actual's Query Definitions list.
		const queries = (column?.nextElementSibling as HTMLElement | null) ?? null;
		queries?.setAttribute(QUERIES_ATTR, "");
		const bar = document.querySelector<HTMLElement>(TOP_BAR);
		const pinTop = `${bar?.offsetHeight ?? 0}px`;
		result?.style.setProperty("--abt-formula-pin-top", pinTop);
		queries?.style.setProperty("--abt-formula-pin-top", pinTop);
		formulaPage.queries = queryNames();
		const panel = mountToNodeWithReturn(CardEditor, {
			content,
			widgetId,
			onMode: (mode) => {
				holder.toggleAttribute(HIDDEN_ATTR, mode !== "formula");
				result?.toggleAttribute(PINNED_ATTR, mode !== "formula");
			},
		});
		holder.parentElement?.setAttribute(GROWS_ATTR, "");
		column?.setAttribute(COLUMN_ATTR, "");
		column?.parentElement?.setAttribute(ROW_ATTR, "");
		column?.parentElement?.parentElement?.setAttribute(STACK_ATTR, "");
		panel.node.setAttribute(PANEL_ATTR, "");
		holder.before(panel.node);
		open = { editor, holder, result, column, queries, panel };
	});

	return () => {
		stop();
		close();
	};
}
