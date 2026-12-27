import { CODE_EDITOR, DATE_RANGE_TRIGGER, MAIN } from "@lib/actual-dom";
import { getCurrentPath } from "@lib/dom/route-watcher";
import { watchDom } from "@lib/dom/dom-watcher";

/*
 * A tighter look for the formula page's Query Definitions: each query folds to one row with
 * its dates and filters summed up, and opens to Actual's own controls.
 */

const PANEL_ATTR = "data-abt-queries";
const CARD_ATTR = "data-abt-query";
const PART_ATTR = "data-abt-query-part";
const OPEN_ATTR = "data-abt-query-open";
const ADDED_ATTR = "data-abt-query-added";
const BTN_ATTR = "data-abt-btn";
const TONE_ATTR = "data-abt-tone";

const QUERY_TITLE = /^QUERY\("((?:[^"]|"")*)"\)$/;
const onFormulaPage = () => /\/reports\/formula(\/|$)/.test(getCurrentPath());

const CHEVRON =
	'<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export const QUERY_PANEL_CSS = `
	[${PART_ATTR}="heading"] {
		margin-bottom: var(--abt-space-4) !important;
	}
	[${PART_ATTR}="heading"] > span {
		font-size: var(--abt-text-lg) !important;
	}
	[${CARD_ATTR}] {
		margin-bottom: var(--abt-space-3) !important;
		padding: var(--abt-space-3) var(--abt-space-4) !important;
		border-radius: var(--abt-radius) !important;
	}
	[${PART_ATTR}="head"] {
		gap: var(--abt-space-3);
		margin: 0 !important;
	}
	[${PART_ATTR}="title"] {
		flex: 1;
		align-items: center;
		gap: var(--abt-space-3) !important;
		min-width: 0;
		cursor: pointer;
	}
	[${PART_ATTR}="title"] > span:not([${PART_ATTR}]) {
		flex-shrink: 0;
		font-size: var(--abt-text-md) !important;
	}
	[${PART_ATTR}="toggle"] {
		display: grid;
		flex-shrink: 0;
		place-items: center;
		width: 20px; /* raw: a small icon button */
		height: 20px; /* raw: a small icon button */
		padding: 0;
		border: 0;
		border-radius: var(--abt-radius-sm);
		background: none;
		color: var(--abt-muted);
		cursor: pointer;
		transition: rotate 0.12s;
	}
	[${PART_ATTR}="toggle"]:hover {
		background: var(--abt-fill);
	}
	[${CARD_ATTR}][${OPEN_ATTR}] [${PART_ATTR}="toggle"] {
		rotate: 90deg;
	}
	/* Fills the row without widening it: the column takes its width from the controls. */
	[${PART_ATTR}="summary"] {
		flex: 1 1 0;
		contain: inline-size;
		min-width: 0;
		overflow: hidden;
		color: var(--abt-muted);
		font-size: var(--abt-text-base);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	[${CARD_ATTR}][${OPEN_ATTR}] [${PART_ATTR}="summary"],
	[${CARD_ATTR}]:not([${OPEN_ATTR}]) > [${PART_ATTR}="dates"],
	[${CARD_ATTR}]:not([${OPEN_ATTR}]) > [${PART_ATTR}="filters"] {
		display: none !important;
	}
	[${PART_ATTR}="dates"] {
		margin: var(--abt-space-4) 0 0 !important;
	}
	[${PART_ATTR}="dates"] > div:first-of-type {
		justify-content: flex-start !important;
		margin-top: 0 !important;
	}
	/* Repeats the preset the mode button already names. */
	[${PART_ATTR}="dates"] > input {
		display: none !important;
	}
	/* "Filters:" in its own column; the filters and the Filter button wrap together beside it. */
	[${PART_ATTR}="filters"] {
		display: grid !important;
		grid-template-columns: max-content minmax(0, 1fr);
		align-items: center;
		column-gap: var(--abt-space-3);
		margin: var(--abt-space-3) 0 0 !important;
	}
	[${PART_ATTR}="filters"] > span {
		align-self: start;
		margin: 0 !important;
		line-height: 28px; /* raw: a filter's height, so the label sits on the first row */
	}
	[${PART_ATTR}="filters"] > div {
		flex-direction: row !important;
		flex-wrap: wrap;
		align-items: center !important;
		gap: var(--abt-space-2) var(--abt-space-3) !important;
		min-width: 0;
		max-width: none !important;
	}
	[${PART_ATTR}="filters"] > div > div:first-of-type {
		align-items: center !important;
		min-width: 0;
	}
	/* Actual spaces each filter from the one above with a top margin, which lifts it off the label. */
	[${PART_ATTR}="filters"] > div > div:first-of-type > div {
		margin: 0 var(--abt-space-3) 0 0 !important;
	}
`;

/** Each query card, found by its `QUERY("name")` title, which Actual doesn't translate. */
function queryCards(): { card: HTMLElement; title: HTMLElement; name: string }[] {
	const found: { card: HTMLElement; title: HTMLElement; name: string }[] = [];
	for (const span of document.querySelectorAll<HTMLElement>(`${MAIN} span`)) {
		const match = span.childElementCount ? null : span.textContent?.trim().match(QUERY_TITLE);
		const title = span.parentElement;
		const card = title?.parentElement?.parentElement;
		if (
			match &&
			title &&
			card &&
			!span.closest(CODE_EDITOR) &&
			card.childElementCount >= 3 &&
			card.querySelector(DATE_RANGE_TRIGGER)
		) {
			found.push({ card, title, name: match[1] });
		}
	}
	return found;
}

/** The text of `el`, with a space between its pieces. */
function words(el: Element | null | undefined): string {
	if (!el) {
		return "";
	}
	const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
	const parts: string[] = [];
	while (walker.nextNode()) {
		const text = walker.currentNode.textContent?.trim();
		if (text) {
			parts.push(text);
		}
	}
	return parts.join(" ");
}

/** "Live · Dec 2026 – Dec 2026 · category is Income": the folded row's line. */
function summary(card: HTMLElement): string {
	const dates = card.querySelector<HTMLElement>(`[${PART_ATTR}="dates"]`);
	const mode = dates?.firstElementChild?.firstElementChild?.textContent?.trim();
	const range = card.querySelector(DATE_RANGE_TRIGGER)?.textContent?.trim();
	const filters = card.querySelector(`[${PART_ATTR}="filters"]`)?.lastElementChild;
	// The last piece is the Filter button; anything before it is the applied filters.
	const applied = filters && filters.childElementCount > 1 ? words(filters.firstElementChild) : "";
	return [mode, range, applied].filter(Boolean).join(" · ");
}

export function startQueryPanel(): () => void {
	/** Which queries are open, by name; those added while the page is open start open. */
	const open = new Map<string, boolean>();
	let seen = false;
	const marked = new Set<Element>();
	const added = new Set<Element>();

	const mark = (el: Element | null | undefined, attr: string, value = "") => {
		if (el && el.getAttribute(attr) !== value) {
			el.setAttribute(attr, value);
			marked.add(el);
		}
	};

	const clear = () => {
		for (const el of added) {
			el.remove();
		}
		added.clear();
		for (const el of marked) {
			for (const attr of [PANEL_ATTR, CARD_ATTR, PART_ATTR, OPEN_ATTR, BTN_ATTR, TONE_ATTR]) {
				el.removeAttribute(attr);
			}
		}
		marked.clear();
		open.clear();
		seen = false;
	};

	const stop = watchDom(() => {
		if (!onFormulaPage()) {
			if (marked.size) {
				clear();
			}
			return;
		}
		const cards = queryCards();
		if (!cards.length) {
			return;
		}
		const list = cards[0].card.parentElement;
		const panel = list?.parentElement;
		const heading = panel?.firstElementChild;
		mark(panel, PANEL_ATTR);
		mark(heading, PART_ATTR, "heading");
		const addButton = heading?.querySelector("button");
		mark(addButton, BTN_ATTR);
		mark(addButton, TONE_ATTR, "accent");

		for (const { card, title, name } of cards) {
			if (!open.has(name)) {
				open.set(name, seen);
			}
			mark(card, CARD_ATTR, name);
			mark(card.children[0], PART_ATTR, "head");
			mark(title, PART_ATTR, "title");
			mark(card.children[1], PART_ATTR, "dates");
			mark(card.children[2], PART_ATTR, "filters");
			card.toggleAttribute(OPEN_ATTR, open.get(name));

			if (!title.querySelector(`[${ADDED_ATTR}]`)) {
				const toggle = document.createElement("button");
				toggle.type = "button";
				toggle.innerHTML = CHEVRON;
				toggle.setAttribute(PART_ATTR, "toggle");
				toggle.setAttribute(ADDED_ATTR, "");
				const line = document.createElement("span");
				line.setAttribute(PART_ATTR, "summary");
				line.setAttribute(ADDED_ATTR, "");
				title.prepend(toggle);
				title.append(line);
				added.add(toggle);
				added.add(line);
				title.addEventListener("click", () => {
					const name = card.getAttribute(CARD_ATTR) ?? "";
					const next = !open.get(name);
					open.set(name, next);
					card.toggleAttribute(OPEN_ATTR, next);
					toggle.setAttribute("aria-expanded", String(next));
				});
			}
			const toggle = title.querySelector(`[${PART_ATTR}="toggle"]`);
			const isOpen = !!open.get(name);
			if (toggle?.getAttribute("aria-expanded") !== String(isOpen)) {
				toggle?.setAttribute("aria-expanded", String(isOpen));
				toggle?.setAttribute("aria-label", `${isOpen ? "Fold" : "Open"} ${name}`);
			}
			const line = title.querySelector(`[${PART_ATTR}="summary"]`);
			const text = summary(card);
			if (line && line.textContent !== text) {
				line.textContent = text;
			}
		}
		seen = true;
	});

	return () => {
		stop();
		clear();
	};
}
