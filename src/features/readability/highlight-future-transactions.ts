import { defineSetting } from "@features/types";
import { Page, matchesPage } from "@lib/actual/pages";
import { CATEGORY_CELL, DATE_CELL, TRANSACTION_ROW } from "@lib/actual-dom";
import { watchDom } from "@lib/dom/dom-watcher";
import { loadDatePrefs, parseDate } from "@lib/format/date-format.svelte";
import { isoDate } from "@lib/format/months";

const FUTURE_ATTR = "data-abt-future";

// !important: Actual's rows and their cells paint their own backgrounds.
const CSS = `
	[${FUTURE_ATTR}] {
		background-color: var(--abt-notice-1) !important;
	}
`;

// The date cell's text, or its input's value while the date is being edited.
function dateOf(row: Element): string | null {
	const cell = row.querySelector(DATE_CELL);
	if (!cell) {
		return null;
	}
	const input = cell.querySelector("input");
	return parseDate(input ? input.value : (cell.textContent ?? ""));
}

// Scheduled rows already say "Upcoming", so only real transactions are tinted.
const isScheduled = (row: Element) =>
	row.querySelector(CATEGORY_CELL)?.firstElementChild?.textContent === "Upcoming";

function start(): () => void {
	let datesKnown = false;

	const mark = () => {
		if (!matchesPage(Page.Accounts)) {
			datesKnown = false;
			return;
		}
		// Dates are in Actual's own format, which is only known once its preferences load.
		if (!datesKnown) {
			datesKnown = true;
			void loadDatePrefs().then(mark);
			return;
		}
		const today = isoDate();
		for (const row of document.querySelectorAll(TRANSACTION_ROW)) {
			const date = dateOf(row);
			const future = date !== null && date > today && !isScheduled(row);
			if (future !== row.hasAttribute(FUTURE_ATTR)) {
				row.toggleAttribute(FUTURE_ATTR, future);
			}
		}
	};

	const unwatch = watchDom(mark);
	return () => {
		unwatch();
		for (const row of document.querySelectorAll(`[${FUTURE_ATTR}]`)) {
			row.removeAttribute(FUTURE_ATTR);
		}
	};
}

export const highlightFutureTransactions = defineSetting({
	type: "checkbox",
	label: "Highlight future transactions",
	description: "Tints transactions dated after today. Scheduled ones keep their Upcoming label.",
	group: "Transactions",
	icon: "calendar",
	context: {
		key: "highlight-future-transactions",
		defaultValue: false,
	},
	css: () => CSS,
	init: start,
});
