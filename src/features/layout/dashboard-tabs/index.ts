import { defineSetting } from "@features/types";
import { HEADER } from "@features/layout/reports-header";
import { REPORTS_PAGE } from "@lib/actual-dom";
import {
	invalidateQueries,
	readDetail,
	loadCurrentBudgetId,
	navigate,
	notify,
	query,
	send,
} from "@lib/actual/actual-api";
import { matchesPage, Page } from "@lib/actual/pages";
import { watchDom } from "@lib/dom/dom-watcher";
import { watchRoute } from "@lib/dom/route-watcher";
import { createLogger } from "@lib/logger";
import { getValue, setValue, watchValue } from "@lib/store";
import { type Mounted, mountToNodeWithReturn } from "@lib/dom/svelte";
import DashboardTabs from "./DashboardTabs.svelte";
import { type DashboardPage, type TabActions, ordered, tabs } from "./state.svelte";

const log = createLogger("dashboard-tabs");

const TABS_ATTR = "data-abt-dashboard-tabs";
const NATIVE_ATTR = "data-abt-dashboard-native";
const HOST_ATTR = "data-abt-dashboard-tabs-host";
const ADD_WIDGET_ATTR = "data-abt-add-widget";
const ARRANGING_ATTR = "data-abt-dashboard-arranging";
const EDITING_ATTR = "data-abt-dashboard-editing";
const EDIT_TOGGLE_ATTR = "data-abt-edit-toggle";
const MENU_ATTR = "data-abt-dashboard-menu";
// ui.css's hooks for drawing Actual's buttons as ABT's own.
const BTN_ATTR = "data-abt-btn";
const TONE_ATTR = "data-abt-tone";
const QUIET_ATTR = "data-abt-controls-quiet";
// Actual shows each widget's menu, marked this way, only while the dashboard is being arranged.
const EDITING = ".react-grid-item .hover-visible.non-draggable-area";

const WITH_TABS = `${HEADER}[${TABS_ATTR}]`;
const TITLE = `${HEADER} > div:first-of-type`;
// Actual's title: "Reports:", the dashboard's name, then its rename pencil (an input while renaming).
const NAME = `${TITLE} > div:nth-of-type(2)`;
const TABS_TITLE = `${WITH_TABS} > div:first-of-type`;
// Holds Actual's dashboard dropdown, a divider, then the widget and dashboard buttons.
const ACTIONS = `${HEADER} > div:last-of-type`;

const DASHBOARD_PATH =
	/^\/reports\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
const RECENT_KEY = "abt-recent-dashboards";
/** Per budget, synced with it (settings-sync), since the dashboards are the budget's. */
const ORDER_KEY = "dashboard-order";

let orderKey = "";

let mounted: Mounted | null = null;
let loading: Promise<void> | null = null;
let loaded = false;
/** Heading for bare /reports, where Actual opens the first dashboard. */
let landing = false;
/** What the last refresh was for, so a mismatch that refreshing can't fix doesn't loop. */
let refreshedFor = "";
/**
 * Edit mode as last toggled through Actual's Edit button, for an empty dashboard, where no
 * widget menus show it. The button only changes its text, which the DOM watcher can't see.
 */
let toggledEditing = false;
let toggledIn: Element | null = null;

const BARE_REPORTS = /^\/reports\/?$/;

function currentId(): string {
	return location.pathname.match(DASHBOARD_PATH)?.[1] ?? "";
}

// Most recent first. Dashboard ids are unique across budgets, so one list serves them all.
function recent(): string[] {
	try {
		const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
		return Array.isArray(list) ? list : [];
	} catch {
		return [];
	}
}

let remembered = "";

function remember(id: string): void {
	if (remembered === id) {
		return;
	}
	remembered = id;
	const list = [id, ...recent().filter((other) => other !== id)].slice(0, 20);
	localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

function refresh(): Promise<void> {
	loading ??= query<(DashboardPage & { tombstone?: boolean })[]>("dashboard_pages")
		.then((rows) => {
			tabs.pages = rows
				.filter((row) => !row.tombstone)
				.map(({ id, name }) => ({ id, name: name ?? "" }));
		})
		.catch(() => {})
		.finally(() => {
			loading = null;
			loaded = true;
			sync();
		});
	return loading;
}

/** Sends a bare /reports visit on to the dashboard last open, when it still exists. */
function openLast(): boolean {
	landing = false;
	const last = recent().find((id) => tabs.pages.some((page) => page.id === id));
	if (!last || last === currentId()) {
		return false;
	}
	navigate(`/reports/${last}`, { replace: true });
	return true;
}

/*
 * Actual's own navigations don't reach ABT's history patch from the extension's isolated world,
 * so a visit to bare /reports is caught on the way in: a link to it, ABT's own navigate, or the
 * page having loaded there.
 */
function onLinkClick(e: MouseEvent): void {
	const link = (e.target as Element | null)?.closest?.("a[href]");
	if (link && BARE_REPORTS.test(new URL((link as HTMLAnchorElement).href).pathname)) {
		landing = true;
	}
}

function onEditToggle(e: MouseEvent): void {
	if ((e.target as Element | null)?.closest?.(`[${EDIT_TOGGLE_ATTR}]`)) {
		toggledEditing = !toggledEditing;
		requestAnimationFrame(sync);
	}
}

function onAbtNavigate(e: Event): void {
	const path = readDetail<{ path: unknown }>(e).path;
	if (typeof path === "string" && BARE_REPORTS.test(path)) {
		landing = true;
	}
}

function loadedOnBareReports(): boolean {
	const entry = performance.getEntriesByType("navigation")[0];
	return !!entry && BARE_REPORTS.test(new URL(entry.name).pathname);
}

function saveOrder(ids: string[]): void {
	tabs.order = ids;
	if (orderKey) {
		setValue(orderKey, ids);
	}
}

async function changed(): Promise<void> {
	invalidateQueries(["dashboards"]);
	await refresh();
}

async function attempt(what: string, action: () => Promise<void>): Promise<void> {
	try {
		await action();
	} catch (err) {
		log.error(`Couldn't ${what}:`, err);
		void notify({ type: "error", message: `Couldn't ${what}. Try again.` });
	}
}

const actions: TabActions = {
	select: (id) => {
		if (id !== currentId()) {
			// Two empty dashboards render the same markup, which the DOM watcher wouldn't notice.
			tabs.current = id;
			navigate(`/reports/${id}`);
		}
	},
	add: () =>
		attempt("add the dashboard", async () => {
			const id = await send<string>("dashboard-create", { name: "New dashboard" });
			await changed();
			navigate(`/reports/${id}`);
		}),
	rename: (id, name) =>
		attempt("rename the dashboard", async () => {
			await send("dashboard-rename", { id, name });
			await changed();
		}),
	duplicate: (page) =>
		attempt("duplicate the dashboard", async () => {
			const id = await send<string>("dashboard-create", { name: `${page.name} copy` });
			const widgets = await query<WidgetRow[]>("dashboard", {
				filter: { dashboard_page_id: page.id },
			});
			for (const widget of widgets.filter((w) => !w.tombstone)) {
				const { type, width, height, x, y, meta } = widget;
				await send("dashboard-add-widget", {
					type,
					width,
					height,
					x,
					y,
					meta: typeof meta === "string" ? JSON.parse(meta) : meta,
					dashboard_page_id: id,
				});
			}
			const ids = ordered().map((p) => p.id);
			ids.splice(ids.indexOf(page.id) + 1, 0, id);
			saveOrder(ids);
			await changed();
			navigate(`/reports/${id}`);
		}),
	move: (id, step) => {
		const ids = ordered().map((p) => p.id);
		const from = ids.indexOf(id);
		const to = from + step;
		if (from < 0 || to < 0 || to >= ids.length) {
			return;
		}
		[ids[from], ids[to]] = [ids[to], ids[from]];
		saveOrder(ids);
	},
	remove: (id) =>
		attempt("delete the dashboard", async () => {
			const list = ordered();
			if (id === tabs.current) {
				const at = list.findIndex((p) => p.id === id);
				const next = list[at + 1] ?? list[at - 1];
				if (next) {
					navigate(`/reports/${next.id}`);
				}
			}
			await send("dashboard-delete", id);
			saveOrder(tabs.order.filter((other) => other !== id));
			await changed();
		}),
};

interface WidgetRow {
	type: string;
	width: number;
	height: number;
	x: number;
	y: number;
	meta: unknown;
	tombstone?: boolean;
}

function unmountTabs(): void {
	mounted?.destroy();
	mounted = null;
	// Only what this feature set; other features may use the same ui.css hooks.
	const header = document.querySelector(HEADER);
	header?.removeAttribute(QUIET_ATTR);
	for (const el of document.querySelectorAll(`[${ADD_WIDGET_ATTR}], [${EDIT_TOGGLE_ATTR}]`)) {
		el.removeAttribute(BTN_ATTR);
		el.removeAttribute(TONE_ATTR);
	}
	for (const attr of [
		TABS_ATTR,
		NATIVE_ATTR,
		ADD_WIDGET_ATTR,
		ARRANGING_ATTR,
		EDITING_ATTR,
		EDIT_TOGGLE_ATTR,
		MENU_ATTR,
	]) {
		for (const el of document.querySelectorAll(`[${attr}]`)) {
			el.removeAttribute(attr);
		}
	}
}

function sync(): void {
	if (!matchesPage(Page.Reports)) {
		return;
	}
	const id = currentId();
	if (id && !loaded) {
		void refresh();
		return;
	}
	if (id && landing && openLast()) {
		return;
	}
	if (id && tabs.pages.some((p) => p.id === id)) {
		remember(id);
	}

	const header = document.querySelector<HTMLElement>(HEADER);
	const title = document.querySelector<HTMLElement>(TITLE);
	if (!header || !title || tabs.pages.length === 0) {
		if (mounted && !mounted.node.isConnected) {
			unmountTabs();
		}
		return;
	}

	if (tabs.current !== id) {
		tabs.current = id;
	}
	// A dashboard added, deleted or renamed through Actual's own controls.
	const name = document.querySelector(NAME)?.textContent?.trim() ?? "";
	const page = tabs.pages.find((p) => p.id === id);
	const stale = !page ? id : name && page.name.trim() !== name ? name : "";
	if (stale && stale !== refreshedFor) {
		refreshedFor = stale;
		void refresh();
	}

	if (mounted?.node.previousElementSibling !== title) {
		mounted?.destroy();
		mounted = mountToNodeWithReturn(DashboardTabs, { actions });
		mounted.node.setAttribute(HOST_ATTR, "");
		title.after(mounted.node);
	}
	// Full height, so the active tab's underline lands on the header's bottom border.
	const style = getComputedStyle(header);
	const margin = `-${style.paddingTop} 0 -${style.paddingBottom}`;
	if (mounted.node.style.margin !== margin) {
		mounted.node.style.margin = margin;
	}
	const label = title.firstElementChild;
	const size = label ? getComputedStyle(label).fontSize : "";
	if (size && mounted.node.style.getPropertyValue("--abt-dashboard-title-size") !== size) {
		mounted.node.style.setProperty("--abt-dashboard-title-size", size);
	}
	header.toggleAttribute(TABS_ATTR, true);

	const dropdown = document.querySelector(ACTIONS)?.firstElementChild;
	const divider = dropdown?.nextElementSibling;
	if (dropdown?.tagName === "BUTTON" && divider?.tagName === "DIV" && !divider.firstChild) {
		dropdown.toggleAttribute(NATIVE_ATTR, true);
		divider.toggleAttribute(NATIVE_ATTR, true);
		// Next comes Add new widget: only while arranging, or on an empty dashboard.
		const addWidget = divider.nextElementSibling;
		const editToggle = addWidget?.nextElementSibling;
		const menu = editToggle?.nextElementSibling;
		if (addWidget?.tagName === "BUTTON" && editToggle?.tagName === "BUTTON") {
			addWidget.toggleAttribute(ADD_WIDGET_ATTR, true);
			editToggle.toggleAttribute(EDIT_TOGGLE_ATTR, true);
			// Drawn as ABT's buttons by ui.css; see its note on data-abt-btn.
			addWidget.toggleAttribute(BTN_ATTR, true);
			editToggle.toggleAttribute(BTN_ATTR, true);
			if (menu?.tagName === "BUTTON") {
				menu.toggleAttribute(MENU_ATTR, true);
			}
		}
	}
	const content = header.parentElement;
	const hasWidgets = !!content?.querySelector(".react-grid-item");
	if (toggledIn !== header) {
		toggledIn = header;
		toggledEditing = false;
	}
	const editing = hasWidgets ? !!content?.querySelector(EDITING) : toggledEditing;
	toggledEditing = editing;
	if (tabs.editing !== editing) {
		tabs.editing = editing;
	}
	const toggle = header.querySelector(`[${EDIT_TOGGLE_ATTR}]`);
	if (toggle && (toggle.getAttribute(TONE_ATTR) === "accent") !== editing) {
		if (editing) {
			toggle.setAttribute(TONE_ATTR, "accent");
		} else {
			toggle.removeAttribute(TONE_ATTR);
		}
	}
	header.toggleAttribute(QUIET_ATTR, true);
	const reports = header.closest(REPORTS_PAGE);
	for (const el of [header, reports]) {
		if (el && el.hasAttribute(EDITING_ATTR) !== editing) {
			el.toggleAttribute(EDITING_ATTR, editing);
		}
	}
	const arranging = editing || !hasWidgets;
	if (header.hasAttribute(ARRANGING_ATTR) !== arranging) {
		header.toggleAttribute(ARRANGING_ATTR, arranging);
	}
}

export const dashboardTabs = defineSetting({
	type: "checkbox",
	label: "Dashboard tabs",
	description:
		"Lists report dashboards as tabs, opens the one you last viewed, and keeps Add new widget for editing.",
	icon: "layoutDashboard",
	group: "Reports",
	context: {
		key: "dashboard-tabs",
		defaultValue: true,
	},
	css: () => `
		${TABS_TITLE} {
			flex-grow: 0 !important;
		}

		${WITH_TABS} > [${HOST_ATTR}] {
			display: flex;
			flex: 1 1 auto;
			align-self: stretch;
			min-width: 0;
		}

		/* The tabs draw their own "Reports" title; the active tab names the dashboard. */
		${WITH_TABS}:not([${ARRANGING_ATTR}]) [${ADD_WIDGET_ATTR}],
		${WITH_TABS}[${EDITING_ATTR}] [${MENU_ATTR}],
		${TABS_TITLE} > div,
		${TABS_TITLE} > button,
		${TABS_TITLE} > input,
		[${NATIVE_ATTR}] {
			display: none !important;
		}

		/* "Done" in place of "Finish editing dashboard"; the button itself is ui.css's .abt-btn. */
		${WITH_TABS}[${EDITING_ATTR}] [${EDIT_TOGGLE_ATTR}] {
			font-size: 0 !important;
		}

		${WITH_TABS}[${EDITING_ATTR}] [${EDIT_TOGGLE_ATTR}]::after {
			content: "Done";
			font-size: var(--abt-text-base);
		}

		${REPORTS_PAGE}[${EDITING_ATTR}] .react-grid-item {
			outline: 1.5px dashed var(--abt-accent-4);
			outline-offset: 2px;
			border-radius: var(--abt-radius);
		}
	`,
	init: async () => {
		const budgetId = await loadCurrentBudgetId();
		orderKey = budgetId ? `${ORDER_KEY}:${budgetId}` : "";
		tabs.order = orderKey ? await getValue<string[]>(orderKey, []) : [];
		const stopOrder = orderKey
			? watchValue<string[]>(orderKey, (order) => (tabs.order = order ?? []))
			: () => {};
		landing = loadedOnBareReports();
		document.addEventListener("click", onLinkClick, true);
		document.addEventListener("click", onEditToggle, true);
		document.addEventListener("abt:api:navigate", onAbtNavigate);
		// Back and forward reach the isolated world, unlike Actual's own pushState.
		const stopRoute = watchRoute(sync);
		const stopDom = watchDom(sync);
		return () => {
			document.removeEventListener("click", onLinkClick, true);
			document.removeEventListener("click", onEditToggle, true);
			document.removeEventListener("abt:api:navigate", onAbtNavigate);
			stopOrder();
			stopRoute();
			stopDom();
			unmountTabs();
		};
	},
});
