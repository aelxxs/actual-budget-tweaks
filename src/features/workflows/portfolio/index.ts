import { addNativeNavLink, followOverlayPage, openOverlayPage } from "@features/core/overlay-page";
import { NAV_BORDER_CSS } from "@features/layout/borders";
import { defineSetting } from "@features/types";
import { icon } from "@lib/icons";
import { Page, matchesPage } from "@lib/actual/pages";
import Portfolio from "./Portfolio.svelte";

export function openPortfolio(): void {
	openOverlayPage(Page.Portfolio, Portfolio);
}

// Undoing takes Actual to the page it thinks the change was made on, closing this one or
// dropping its address.
const UNDO_SETTLES = 500;

/** Keeps the page open through a Ctrl+Z pressed on it. Returns a cleanup. */
function stayThroughUndo(): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const onKey = (e: KeyboardEvent) => {
		if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || !matchesPage(Page.Portfolio)) {
			return;
		}
		clearTimeout(timer);
		timer = setTimeout(openPortfolio, UNDO_SETTLES);
	};
	document.addEventListener("keydown", onKey, true);
	return () => {
		clearTimeout(timer);
		document.removeEventListener("keydown", onKey, true);
	};
}

/** Experimental: a page for investments, worked out from the purchases and sales you record. */
export const portfolioPage = defineSetting({
	type: "checkbox",
	label: "Portfolio",
	description: "A page for tracking your investments, opened from the sidebar.",
	icon: "portfolio",
	experimental: true,
	writes:
		"Saves the portfolio's own records in the budget when you add, edit, reorder, import or delete them, or update prices. Your accounts and transactions in Actual are never changed.",
	context: {
		key: "portfolio",
		defaultValue: false,
	},
	css: () => NAV_BORDER_CSS,
	init: () => {
		const stopFollowing = followOverlayPage(Page.Portfolio, openPortfolio);
		const removeLink = addNativeNavLink({
			attr: "data-abt-portfolio-link",
			label: "Portfolio",
			iconSvg: icon("portfolio", { size: 15 }),
			page: Page.Portfolio,
			open: openPortfolio,
		});
		const stopUndo = stayThroughUndo();
		return () => {
			stopUndo();
			removeLink();
			stopFollowing();
		};
	},
});
