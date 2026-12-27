import { defineSetting } from "@features/types";
import { TABLE } from "@lib/actual-dom";
import { Page, matchesPage } from "@lib/actual/pages";
import { watchDom } from "@lib/dom/dom-watcher";
import { mount, unmount } from "svelte";
import AddPayees from "./AddPayees.svelte";

const HOST_ATTR = "data-abt-add-payees";

/** The Payees toolbar's empty actions slot, left of the filter (where Rules has "Create new rule"). */
function actionsSlot(): Element | null {
	let page = document.querySelector(TABLE)?.parentElement ?? null;
	while (page && !page.querySelector("[data-abt-search]")) {
		page = page.parentElement;
	}
	const toolbar = [...(page?.children ?? [])].find((el) => el.querySelector("[data-abt-search]"));
	return toolbar?.firstElementChild ?? null;
}

export const addPayees = defineSetting({
	type: "checkbox",
	label: "Add payees",
	description: "A button on the Payees page adds new payees, one per line.",
	group: "Transactions",
	icon: "plus",
	writes: "Creates the payees you type when you click Add.",
	context: {
		key: "add-payees",
		defaultValue: false,
	},
	init: () => {
		let host: HTMLElement | null = null;
		let instance: ReturnType<typeof mount> | null = null;

		function remove() {
			if (instance) {
				void unmount(instance);
				instance = null;
			}
			host?.remove();
			host = null;
		}

		function scan() {
			const slot = matchesPage(Page.Payees) ? actionsSlot() : null;
			if (host && host.parentElement === slot) {
				return;
			}
			remove();
			if (slot) {
				host = document.createElement("span");
				host.setAttribute(HOST_ATTR, "");
				slot.append(host);
				instance = mount(AddPayees, { target: host });
			}
		}

		const unwatch = watchDom(scan);
		scan();
		return () => {
			unwatch();
			remove();
		};
	},
});
