import { defineSetting } from "@features/types";
import { FORMULA_SHOW_TITLE, MAIN, TITLE_EDIT_BUTTON } from "@lib/actual-dom";
import { matchesPage, Page } from "@lib/actual/pages";
import { getCurrentPath } from "@lib/dom/route-watcher";
import { watchDom } from "@lib/dom/dom-watcher";
import { glyphElement, glyphNamed, GLYPH_PREFIX } from "@lib/glyph-icons";
import { type Mounted, mountToNodeWithReturn } from "@lib/dom/svelte";
import Badge from "./Badge.svelte";
import Card from "./Card.svelte";
import { type RichCard, cardTone, parseCard } from "./parse";
import { startCardEditor, CARD_EDITOR_CSS } from "./card-editor";
import { QUERY_PANEL_CSS, startQueryPanel } from "./query-panel";

const CARD_ATTR = "data-abt-rich-formula";
const RESULT_ATTR = "data-abt-rich-formula-result";
const TITLE_ATTR = "data-abt-rich-formula-title";
const PART_ATTR = "data-abt-rich-formula-part";
const PREVIEW_ATTR = "data-abt-rich-formula-preview";

const LABELLED = "[data-abt-reports-dashboard] .react-grid-item [aria-label]";
/** The formula card's own page, whose result previews the card. */
const ON_FORMULA_PAGE = /\/reports\/formula(\/|$)/;

const onFormulaPage = () => ON_FORMULA_PAGE.test(getCurrentPath());

/**
 * The card's name for the preview's title row, or null when its Show title switch is off.
 * Searched for outward from the preview, as the sidebar's budget name is editable the same way.
 */
function previewTitle(result: HTMLElement): string | null {
	const toggle = document.querySelector<HTMLInputElement>(FORMULA_SHOW_TITLE);
	if (toggle && !toggle.checked) {
		return null;
	}
	for (let el = result.parentElement; el; el = el.parentElement) {
		const edit = el.querySelector(TITLE_EDIT_BUTTON);
		if (edit) {
			return edit.parentElement?.textContent?.trim() ?? "";
		}
	}
	return "";
}

/** Formula results: Actual labels each with its whole text and draws it in a span hidden from AT. */
function results(): HTMLElement[] {
	const scope = onFormulaPage() ? `${MAIN} [aria-label]` : LABELLED;
	return [...document.querySelectorAll<HTMLElement>(scope)].filter((el) =>
		el.firstElementChild?.matches('span[aria-hidden="true"]'),
	);
}

interface Enhanced {
	label: string;
	item: HTMLElement;
	title: HTMLElement | null;
	parts: (Mounted | Element)[];
	observer: MutationObserver;
}

/** The row holding Actual's card name, when the card shows it. */
function titleOf(result: HTMLElement): HTMLElement | null {
	const body = result.parentElement?.parentElement?.parentElement;
	const heading = body?.firstElementChild?.querySelector(":scope > h2");
	return heading?.parentElement ?? null;
}

function build(
	result: HTMLElement,
	item: HTMLElement,
	card: RichCard,
	label: string,
	onChange: () => void,
): Enhanced {
	const title = titleOf(result);
	const parts: (Mounted | Element)[] = [];
	const preview = !item.matches(".react-grid-item");
	const body = mountToNodeWithReturn(Card, {
		card,
		showBadge: !title,
		title: preview ? previewTitle(result) : null,
	});
	body.node.setAttribute(PART_ATTR, "body");
	body.node.setAttribute("aria-hidden", "true");
	result.append(body.node);
	parts.push(body);

	if (title) {
		title.setAttribute(TITLE_ATTR, "");
		const glyph = card.icon ? glyphNamed(`${GLYPH_PREFIX}${card.icon}`) : undefined;
		if (glyph) {
			const icon = glyphElement(glyph, 16);
			icon.setAttribute(PART_ATTR, "icon");
			title.prepend(icon);
			parts.push(icon);
		}
		if (card.badge) {
			const badge = mountToNodeWithReturn(Badge, {
				text: card.badge.text,
				tone: card.badge.tone ?? cardTone(card) ?? "neutral",
			});
			badge.node.setAttribute(PART_ATTR, "badge");
			title.append(badge.node);
			parts.push(badge);
		}
	}

	item.setAttribute(CARD_ATTR, "");
	// On the formula page Actual previews the result in a box shorter than a dashboard card.
	if (!item.matches(".react-grid-item")) {
		item.parentElement?.setAttribute(PREVIEW_ATTR, "");
	}
	result.setAttribute(RESULT_ATTR, "");
	result.style.setProperty("--abt-formula-color", getComputedStyle(result).color);
	// A new result only changes the label, which the shared DOM watcher doesn't see.
	const observer = new MutationObserver(onChange);
	observer.observe(result, { attributes: true, attributeFilter: ["aria-label"] });
	return { label, item, title, parts, observer };
}

function clear(result: HTMLElement, entry: Enhanced): void {
	entry.observer.disconnect();
	for (const part of entry.parts) {
		if (part instanceof Element) {
			part.remove();
		} else {
			part.destroy();
		}
	}
	entry.title?.removeAttribute(TITLE_ATTR);
	entry.item.removeAttribute(CARD_ATTR);
	entry.item.parentElement?.removeAttribute(PREVIEW_ATTR);
	result.removeAttribute(RESULT_ATTR);
	result.style.removeProperty("--abt-formula-color");
}

export const richFormulaCards = defineSetting({
	type: "checkbox",
	label: "Rich formula cards",
	description: "Build formula cards from fields, laid out with a badge, bars and meters.",
	group: "Reports",
	icon: "calculator",
	experimental: true,
	context: {
		key: "rich-formula-cards",
		defaultValue: false,
	},
	css: () => `
		[${RESULT_ATTR}] {
			position: relative !important;
		}
		[${PREVIEW_ATTR}] {
			flex: none !important;
			height: 210px !important; /* raw: a two-row dashboard card */
		}
		/* Actual's text stays for screen readers and its own sizing; ABT's layout draws over it. */
		[${RESULT_ATTR}] > span[aria-hidden="true"] {
			visibility: hidden;
		}
		[${PART_ATTR}="body"] {
			position: absolute;
			inset: 0;
		}
		[${TITLE_ATTR}] {
			flex-direction: row !important;
			align-items: center;
			gap: var(--abt-space-3);
			padding-bottom: 0 !important; /* the result's own margin spaces it */
		}
		/* Actual spaces the name from the result below it, which now sits in a row. */
		[${TITLE_ATTR}] > h2 {
			flex: 0 1 auto;
			min-width: 0;
			margin-bottom: 0 !important;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		/* The name and badge each take their own width and shrink, in proportion, only when both don't fit. */
		[${PART_ATTR}="badge"] {
			display: flex;
			flex: 0 1 auto;
			min-width: 0;
			margin-left: auto;
		}
		[${PART_ATTR}="icon"] {
			flex: none;
			color: var(--abt-muted);
		}
		[${CARD_ATTR}] [data-tone="good"] {
			--tone: var(--color-budgetNumberPositive);
			--tone-bg: var(--abt-positive-3);
		}
		[${CARD_ATTR}] [data-tone="warn"] {
			--tone: var(--color-warningText);
			--tone-bg: var(--abt-warning-3);
		}
		[${CARD_ATTR}] [data-tone="bad"] {
			--tone: var(--color-errorText);
			--tone-bg: var(--abt-danger-3);
		}
		${CARD_EDITOR_CSS}
		${QUERY_PANEL_CSS}
	`,
	init: () => {
		const enhanced = new Map<HTMLElement, Enhanced>();

		const sync = () => {
			for (const [result, entry] of enhanced) {
				if (!result.isConnected || !matchesPage(Page.Reports)) {
					clear(result, entry);
					enhanced.delete(result);
				}
			}
			if (!matchesPage(Page.Reports)) {
				return;
			}
			for (const result of results()) {
				// The preview also redraws when the card's name or its Show title switch changes.
				const label = `${result.getAttribute("aria-label") ?? ""}\u0000${onFormulaPage() ? previewTitle(result) : ""}`;
				const entry = enhanced.get(result);
				if (entry?.label === label) {
					continue;
				}
				if (entry) {
					clear(result, entry);
					enhanced.delete(result);
				}
				const card = parseCard(result.getAttribute("aria-label") ?? "");
				const item = result.closest<HTMLElement>(".react-grid-item") ?? result.parentElement;
				if (card && item) {
					enhanced.set(result, build(result, item, card, label, sync));
				}
			}
		};

		const stop = watchDom(sync);
		const onToggle = (e: Event) => {
			if ((e.target as Element).matches?.(FORMULA_SHOW_TITLE)) {
				sync();
			}
		};
		document.addEventListener("change", onToggle);
		const stopEditor = startCardEditor();
		const stopQueries = startQueryPanel();
		return () => {
			stop();
			stopEditor();
			stopQueries();
			document.removeEventListener("change", onToggle);
			for (const [result, entry] of enhanced) {
				clear(result, entry);
			}
			enhanced.clear();
		};
	},
});
