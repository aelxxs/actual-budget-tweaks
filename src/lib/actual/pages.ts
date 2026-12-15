import { getCurrentPath } from "@lib/dom/route-watcher";
import { PAYEES_LINK, SETTINGS_LINK, SETTINGS_PAGE_LINK, SIDEBAR_NAV } from "@lib/actual-dom";
import { UUID } from "@lib/ids";

/** Known top-level routes in the Actual Budget app, matched as a `pathname` substring. */
export enum Page {
	Budget = "budget",
	Accounts = "accounts",
	Reports = "reports",
	Schedules = "schedules",
	Payees = "payees",
	Rules = "rules",
	BankSync = "bank-sync",
	Tags = "tags",
	Settings = "settings",
	Calendar = "calendar",
	Graph = "graph",
	Portfolio = "portfolio",
}

/**
 * A view ABT draws over Actual's page (the calendar, the graph), which counts as the page while open.
 * Only while its element is mounted on the same route, so a navigation or teardown nobody
 * reported (Actual's own route changes aren't visible to content scripts) can't leave it stuck.
 */
let overlay: { page: Page; el: Element; path: string } | null = null;

export function setOverlayPage(page: Page, el: Element): void {
	overlay = { page, el, path: getCurrentPath() };
}

export function clearOverlayPage(): void {
	overlay = null;
}

/** An overlay's address: the page under it plus this hash, so a reload brings it back. */
export const overlayHash = (page: Page) => `#${page}`;
const OVERLAY_PAGES: readonly Page[] = [Page.Calendar, Page.Graph, Page.Portfolio];

/** The overlay the address names; on a reload it counts before it has mounted, so the page under it stays untouched. */
export function addressedOverlay(): Page | undefined {
	return OVERLAY_PAGES.find((page) => location.hash === overlayHash(page));
}

/** Pages Actual can put under /settings/ (actualbudget/actual#9110, #9193). */
const SETTINGS_PAGES: readonly Page[] = [
	Page.Schedules,
	Page.Payees,
	Page.Rules,
	Page.BankSync,
	Page.Tags,
];

/** Which of them the user keeps in the sidebar instead, set from Actual's sidebar menu pref. */
let sidebarPages: readonly Page[] = [Page.Schedules];

export function setSidebarPages(pages: readonly Page[]): void {
	sidebarPages = pages;
}

export function matchesPage(page: Page): boolean {
	if (overlay?.el.isConnected && overlay.path === getCurrentPath()) {
		return page === overlay.page;
	}
	const addressed = addressedOverlay();
	if (addressed) {
		return page === addressed;
	}
	const path = getCurrentPath();
	// On /settings/payees, Payees is the page, not Settings.
	if (page === Page.Settings && SETTINGS_PAGES.some((p) => path.includes(`/${p}`))) {
		return false;
	}
	// Actual's Uncategorized list is the account page under another route.
	if (page === Page.Accounts && path.startsWith("/categories/")) {
		return true;
	}
	return path.includes(page);
}

let nestedSettings = false;

/** Newer Actual drops the sidebar's More menu and links its settings sub-pages under /settings/. */
function usesNestedSettings(): boolean {
	if (nestedSettings) {
		return true;
	}
	const nav = document.querySelector(SIDEBAR_NAV);
	nestedSettings =
		!!document.querySelector(SETTINGS_PAGE_LINK) ||
		(!!nav?.querySelector(SETTINGS_LINK) && !nav.querySelector(PAYEES_LINK));
	return nestedSettings;
}

export function pagePath(page: Page): string {
	return SETTINGS_PAGES.includes(page) && !sidebarPages.includes(page) && usesNestedSettings()
		? `/settings/${page}`
		: `/${page}`;
}

/** Actual renders its mobile app below its "small" breakpoint (512px), a separate component tree. */
export const DESKTOP_QUERY = "(min-width: 512px)";

/** Keeps CSS written against desktop markup out of the mobile view. */
export function desktopOnly(css: string): string {
	return `@media ${DESKTOP_QUERY} {\n${css}\n}`;
}

/** Keeps CSS for Actual's mobile markup out of the desktop view. */
export function mobileOnly(css: string): string {
	return `@media not all and ${DESKTOP_QUERY} {\n${css}\n}`;
}

export function isMobileView(): boolean {
	return !matchMedia(DESKTOP_QUERY).matches;
}

const ACCOUNT_PATH = new RegExp(`^/accounts/(${UUID})`);

/** The id of the account whose page is open; null on any other page, the all-accounts views included. */
export function currentAccountId(): string | null {
	return getCurrentPath().match(ACCOUNT_PATH)?.[1] ?? null;
}
