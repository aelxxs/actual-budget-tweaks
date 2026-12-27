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
	/* Grows with its queries too, so both columns scroll with the page. */
	[${QUERIES_ATTR}] {
		flex: 0 0 clamp(340px, 38%, 480px); /* raw: about Actual's own width for the list */
		align-self: flex-start !important;
		overflow: visible !important;
	}
	/* The result stays in view, under the top bar, while the Builder's fields scroll under it. */
	[${PINNED_ATTR}] {
		position: sticky;
		top: var(--abt-formula-pin-top, 0px);
		z-index: 3;
		background: var(--color-pageBackground);
	}
`;

/** Adds the Builder above a saved formula card's own editor. */
export function startCardEditor(): () => void {
	let open: {
		editor: HTMLElement;
		holder: HTMLElement;
		result: HTMLElement | null;
		queries: Element | null;
		panel: Mounted;
	} | null = null;

	const close = () => {
		open?.panel.destroy();
		open?.result?.removeAttribute(PINNED_ATTR);
		open?.result?.style.removeProperty("--abt-formula-pin-top");
		open?.queries?.removeAttribute(QUERIES_ATTR);
		open?.holder.removeAttribute(HIDDEN_ATTR);
		open?.holder.parentElement?.removeAttribute(GROWS_ATTR);
		open?.holder.parentElement?.parentElement?.removeAttribute(COLUMN_ATTR);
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
		// Actual's column: the title switch, the result, then the formula's own area.
		const column = holder.parentElement?.parentElement;
		const result = (holder.parentElement?.previousElementSibling as HTMLElement | null) ?? null;
		// Beside the column, Actual's Query Definitions list.
		const queries = column?.nextElementSibling ?? null;
		queries?.setAttribute(QUERIES_ATTR, "");
		const bar = document.querySelector<HTMLElement>(TOP_BAR);
		result?.style.setProperty("--abt-formula-pin-top", `${bar?.offsetHeight ?? 0}px`);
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
		holder.parentElement?.parentElement?.setAttribute(COLUMN_ATTR, "");
		panel.node.setAttribute(PANEL_ATTR, "");
		holder.before(panel.node);
		open = { editor, holder, result, queries, panel };
	});

	return () => {
		stop();
		close();
	};
}
