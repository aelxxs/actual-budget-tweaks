import { loadCurrentBudgetId, notify, send } from "@lib/actual/actual-api";
import { watchDom } from "@lib/dom/dom-watcher";
import { createLogger } from "@lib/logger";
import { getValue, hasValue, onSetValue, removeValue, setValue } from "@lib/store";
import { reapplySetting } from "./runtime";
import type { Setting } from "./types";
import { BUDGET_LINK } from "@lib/actual-dom";

const log = createLogger("sync");

/** Actual's synced prefs are one table shared with its own keys; ours never collide. */
const PREFIX = "abt:";
/** Settings kept outside any setting's own key; their readers watch storage, so they apply live. */
const EXTRA_KEYS = [
	"theme-effects",
	"category-colors",
	"abt-account-icons",
	"abt-category-icons",
	"scheduled-in-date-order",
];
/**
 * The budget's own data, shared by everyone who opens it. Every other synced key is a person's
 * look and feel, kept per user when the server has several (see remoteKey).
 */
const BUDGET_DATA = new Set(["category-colors", "abt-account-icons", "abt-category-icons"]);
const ACTUALI_ACCOUNT_ICON_PREFIX = "actuali:icon:account:";
const LOGO_URL_RE = /^https:\/\/t1\.gstatic\.com\/faviconV2(?:\?|$)/i;

function parseActualiAccountIcon(
	raw: string | null | undefined,
): { type: "emoji" | "url"; value: string } | null {
	if (!raw) {
		return null;
	}
	try {
		const parsed = JSON.parse(raw) as { icon?: unknown };
		if (typeof parsed?.icon !== "string") {
			return null;
		}
		if (parsed.icon.startsWith("logo:")) {
			const url = parsed.icon.slice("logo:".length);
			return LOGO_URL_RE.test(url) ? { type: "url", value: url } : null;
		}
		if (parsed.icon.startsWith("emoji:")) {
			const emoji = parsed.icon.slice("emoji:".length);
			return emoji ? { type: "emoji", value: emoji } : null;
		}
		return null;
	} catch {
		return null;
	}
}

/**
 * Read-only fallback from Actuali's per-account preference rows (`actuali:icon:account:<id>`).
 * ABT's own `abt:abt-account-icons` entries take precedence and Actuali entries are never pushed back.
 */
function mergeActualiAccountIcons(
	value: unknown,
	prefs: Record<string, string | null | undefined>,
): Record<string, unknown> | undefined {
	const base =
		value && typeof value === "object" && !Array.isArray(value)
			? { ...(value as Record<string, unknown>) }
			: {};
	let added = false;
	for (const [prefKey, raw] of Object.entries(prefs)) {
		if (!prefKey.startsWith(ACTUALI_ACCOUNT_ICON_PREFIX)) {
			continue;
		}
		const accountId = prefKey.slice(ACTUALI_ACCOUNT_ICON_PREFIX.length);
		if (!accountId || accountId in base) {
			continue;
		}
		const icon = parseActualiAccountIcon(raw);
		if (icon) {
			base[accountId] = icon;
			added = true;
		}
	}
	if (added) {
		return base;
	}
	return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

/**
 * Data this browser keeps per budget, keyed by the budget's local id, which differs on every
 * device. The budget itself stores just its own copy, under `remote`.
 */
interface BudgetScoped {
	remote: string;
	/** Whether a local write to `key` is this budget's data; returns the value to save. */
	fromWrite: (key: string, value: unknown, budgetId: string) => { value: unknown } | null;
	read: (budgetId: string) => Promise<unknown>;
	write: (budgetId: string, value: unknown) => Promise<void>;
	/** Its readers watch storage, so adopting it needs no reload. */
	watched: boolean;
	/** One person's look and feel rather than the budget's data: kept per user, as remoteKey does. */
	personal?: boolean;
}

function perBudgetKey(base: string, personal = false): BudgetScoped {
	const local = (id: string) => `${base}:${id}`;
	return {
		remote: base,
		personal,
		fromWrite: (key, value, id) => (key === local(id) ? { value } : null),
		read: async (id) => ((await hasValue(local(id))) ? getValue(local(id), null) : undefined),
		write: (id, value) => setValue(local(id), value),
		watched: true,
	};
}

const BUDGET_ICONS_KEY = "abt-budget-icons";
const BUDGET_SCOPED: BudgetScoped[] = [
	perBudgetKey("experimental-sidebar-groups"),
	perBudgetKey("experimental-sidebar-account-groups"),
	perBudgetKey("experimental-sidebar-group-sections"),
	perBudgetKey("experimental-sidebar-account-order"),
	perBudgetKey("abt-sidebar-shortcuts"),
	// Card layouts: each budget its own, and on a shared budget each person their own.
	perBudgetKey("insights-cards", true),
	perBudgetKey("summary-slots", true),
	// Imports waiting for review: the budget's work, so shared by everyone who opens it.
	perBudgetKey("sync-recap-queue"),
	// Each loan's rate and payment: about the budget's accounts, so shared the same way.
	perBudgetKey("loan-payoff-plans"),
	{
		// One map here for every budget; each budget keeps only its own icon, null once removed.
		remote: "budget-icon",
		fromWrite: (key, value, id) =>
			key === BUDGET_ICONS_KEY ? { value: (value as Record<string, unknown>)[id] ?? null } : null,
		read: async (id) => (await getValue<Record<string, unknown>>(BUDGET_ICONS_KEY, {}))[id] ?? null,
		write: async (id, value) => {
			const icons = { ...(await getValue<Record<string, unknown>>(BUDGET_ICONS_KEY, {})) };
			if (value == null) {
				delete icons[id];
			} else {
				icons[id] = value;
			}
			await setValue(BUDGET_ICONS_KEY, icons);
		},
		watched: true,
	},
];

let applying = false;
// Set by an import, which reloads the page once done; a pull meanwhile would undo it.
let paused = false;
let pulling: Promise<void> | null = null;
let budgetId: string | undefined;
const synced = new Set(EXTRA_KEYS);

// The signed-in user, asked once per budget opened; null without a server or multi-user login.
let user: Promise<string | null> | null = null;
function currentUser(): Promise<string | null> {
	user ??= send<{ userId?: string | null } | null>("subscribe-get-user").then(
		(u) => u?.userId ?? null,
		() => null,
	);
	return user;
}

/** Where a key lives in the budget: a person's settings under their user, budget data shared. */
async function remoteKey(key: string): Promise<string> {
	if (!synced.has(key) || BUDGET_DATA.has(key)) {
		return PREFIX + key;
	}
	const id = await currentUser();
	return id ? `${PREFIX}${id}:${key}` : PREFIX + key;
}

const isBudgetLoaded = () => !!document.querySelector(BUDGET_LINK);

// Chrome's storage hands objects back with their keys sorted, so key order can't count.
function sameValue(a: unknown, b: unknown): boolean {
	if (a === b) {
		return true;
	}
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
		return false;
	}
	if (Array.isArray(a) !== Array.isArray(b)) {
		return false;
	}
	const ak = Object.keys(a);
	const bk = Object.keys(b);
	if (ak.length !== bk.length) {
		return false;
	}
	return ak.every(
		(k) =>
			k in b && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
	);
}

/** Where a budget-scoped key lives in the budget. */
async function scopedRemoteKey(scoped: BudgetScoped): Promise<string> {
	const id = scoped.personal ? await currentUser() : null;
	return id ? `${PREFIX}${id}:${scoped.remote}` : PREFIX + scoped.remote;
}

async function push(key: string, value: unknown, remote?: string): Promise<void> {
	log.info(`saving "${key}" to the budget`);
	const id = remote ?? (await remoteKey(key));
	return send<void>("preferences/save", { id, value: JSON.stringify(value) }).catch((err) =>
		log.error(`failed to save "${key}"`, err),
	);
}

/** Saves every stored setting to the open budget, for writes that bypass setValue (imports). */
export async function pushStoredSettings(): Promise<void> {
	if (!isBudgetLoaded()) {
		return;
	}
	const keys = [...synced];
	const stored = await Promise.all(keys.map(async (key) => ((await hasValue(key)) ? key : null)));
	await Promise.all(
		stored.filter((key) => key !== null).map(async (key) => push(key, await getValue(key, null))),
	);
	const id = budgetId;
	if (!id) {
		return;
	}
	await Promise.all(
		BUDGET_SCOPED.map(async (scoped) => {
			const value = await scoped.read(id);
			if (value !== undefined) {
				await push(scoped.remote, value, await scopedRemoteKey(scoped));
			}
		}),
	);
}

/** Replaces every stored setting with `data` and saves it to the open budget. Reload after. */
export async function importStoredSettings(data: Record<string, unknown>): Promise<void> {
	paused = true;
	await pulling;
	const stale = Object.keys(await browser.storage.local.get(null)).filter((k) => !(k in data));
	await browser.storage.local.remove(stale);
	await browser.storage.local.set(data);
	await pushStoredSettings();
}

/**
 * Empties every ABT key in the open budget, for every user, and stops syncing until the reload.
 * Actual can't delete a preference row, so null is as far as it goes.
 */
export async function clearBudgetSettings(): Promise<void> {
	paused = true;
	await pulling;
	const prefs = await send<Record<string, string | null | undefined>>("preferences/get");
	for (const id of Object.keys(prefs)) {
		if (id.startsWith(PREFIX) && prefs[id] != null) {
			await send("preferences/save", { id, value: null });
		}
	}
}

/**
 * Settings follow the open budget: missing values use defaults, never another budget's cache.
 * On a shared budget each person's look and feel is their own, while the
 * budget's data (groups, colours, icons) is everyone's. Browser storage stays the cache that
 * every page paints from.
 */
const pulledListeners = new Set<() => void>();
// The open budget's settings have been read; mirrors `pulled` for code outside the sync.
let pulledNow = false;

/** Calls back each time a budget's settings have been read, after which changes sync to it. */
export function onSettingsPulled(listener: () => void): () => void {
	if (pulledNow) {
		queueMicrotask(listener);
	}
	pulledListeners.add(listener);
	return () => pulledListeners.delete(listener);
}

export function startSettingsSync(settings: Setting[]): () => void {
	const live = new Map<string, Setting>();
	// Extra keys a custom setting reads, which reapply it when they change.
	const owners = new Map<string, Setting>();
	const defaults = new Map<string, unknown>();
	for (const s of settings) {
		if (s.type === "core") {
			continue;
		}
		synced.add(s.context.key);
		defaults.set(s.context.key, s.context.defaultValue);
		if (s.type !== "custom" || s.apply) {
			live.set(s.context.key, s);
		}
		if (s.type === "custom" && s.apply) {
			for (const key of s.syncs ?? []) {
				synced.add(key);
				owners.set(key, s);
			}
		}
	}

	// Writes before the budget's settings are read (a feature starting up) would overwrite them.
	let pulled = false;

	onSetValue((key, value) => {
		if (applying || paused || !pulled || !isBudgetLoaded()) {
			return;
		}
		if (synced.has(key)) {
			void push(key, value);
		}
		if (!budgetId) {
			return;
		}
		for (const scoped of BUDGET_SCOPED) {
			const write = scoped.fromWrite(key, value, budgetId);
			if (write) {
				void scopedRemoteKey(scoped).then((id) => push(scoped.remote, write.value, id));
			}
		}
	});

	async function adopt(key: string, write: () => Promise<void>): Promise<void> {
		log.info(`adopting "${key}" from the budget`);
		applying = true;
		try {
			await write();
		} finally {
			applying = false;
		}
	}

	let again = false;

	async function pull(): Promise<void> {
		// Actual only fetches other devices' changes when it syncs; local budgets just error.
		await send("sync").catch(() => {});
		const prefs = await send<Record<string, string | null | undefined>>("preferences/get");
		const needsReload: string[] = [];
		for (const key of synced) {
			const own = await remoteKey(key);
			// A person's first visit since settings are kept per user starts from what the budget
			// shared; an emptied shared row counts as nothing to start from.
			const firstVisit = own !== PREFIX + key && prefs[own] === undefined;
			const remote = firstVisit ? (prefs[PREFIX + key] ?? undefined) : prefs[own];
			// getValue reads a stored null as missing, which would never match the budget's "null".
			const local = (await hasValue(key)) ? await getValue<unknown>(key, null) : undefined;
			let value = defaults.get(key);
			if (remote != null) {
				try {
					value = JSON.parse(remote);
				} catch {
					log.error(`invalid preference "${key}"; using its default`);
				}
			}
			// Their own copy from now on, which their later changes update.
			if (firstVisit && remote != null) {
				void push(key, value);
			}
			if (key === "abt-account-icons") {
				value = mergeActualiAccountIcons(value, prefs);
			}
			if (sameValue(local, value)) {
				continue;
			}
			await adopt(key, () => (value === undefined ? removeValue(key) : setValue(key, value)));
			const setting = live.get(key);
			const owner = owners.get(key);
			if (setting) {
				await reapplySetting(setting, value);
			} else if (owner && owner.type !== "core") {
				await reapplySetting(owner, await getValue(owner.context.key, owner.context.defaultValue));
			} else if (!EXTRA_KEYS.includes(key)) {
				needsReload.push(key);
			}
		}

		budgetId = await loadCurrentBudgetId().catch(() => undefined);
		const id = budgetId;
		if (id) {
			for (const scoped of BUDGET_SCOPED) {
				const remoteId = await scopedRemoteKey(scoped);
				const remote = prefs[remoteId];
				const local = await scoped.read(id);
				if (remote === undefined) {
					if (local !== undefined) {
						void push(scoped.remote, local, remoteId);
					}
					continue;
				}
				if (remote === null) {
					continue;
				}
				let value: unknown;
				try {
					value = JSON.parse(remote);
				} catch {
					continue;
				}
				if (sameValue(local, value)) {
					continue;
				}
				await adopt(scoped.remote, () => scoped.write(id, value));
				if (!scoped.watched) {
					needsReload.push(scoped.remote);
				}
			}
		}
		pulled = true;
		pulledNow = true;
		for (const listener of pulledListeners) {
			listener();
		}
		if (needsReload.length) {
			log.info("synced settings that need a reload", needsReload);
			await notify(
				{
					message: "Some ABT settings changed in this budget. Reload to apply them.",
					sticky: true,
				},
				{ title: "Reload", action: () => location.reload() },
			);
		}
	}

	// Coalesced, so a burst of triggers runs at most one more pull after the current one.
	function schedulePull(): void {
		if (paused || !isBudgetLoaded()) {
			return;
		}
		if (pulling) {
			again = true;
			return;
		}
		pulling = pull()
			.catch((err) => log.error("pull failed", err))
			.finally(() => {
				pulling = null;
				if (again) {
					again = false;
					schedulePull();
				}
			});
	}

	// A budget opening (or switching to another) is the cue to adopt its settings.
	let loaded = false;
	const unwatch = watchDom(() => {
		const now = isBudgetLoaded();
		// Forgotten until the next pull reads it, so a switch can't file writes under the old one.
		// The user too: closing a budget is where someone signs out or another signs in.
		if (!now) {
			budgetId = undefined;
			user = null;
			pulled = false;
			pulledNow = false;
		}
		if (now && !loaded) {
			schedulePull();
		}
		loaded = now;
	});
	loaded = isBudgetLoaded();
	if (loaded) {
		schedulePull();
	}

	// Actual exposes no event for other devices' changes or for Ctrl+Z reverting ours, so
	// re-check when either is likely. Focus covers switching windows, which isn't a visibility change.
	const onFocus = () => schedulePull();
	const onVisible = () => document.visibilityState === "visible" && schedulePull();
	const onKey = (e: KeyboardEvent) => {
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
			setTimeout(schedulePull, 300);
		}
	};
	window.addEventListener("focus", onFocus);
	document.addEventListener("visibilitychange", onVisible);
	document.addEventListener("keydown", onKey, true);

	return () => {
		onSetValue(null);
		unwatch();
		window.removeEventListener("focus", onFocus);
		document.removeEventListener("visibilitychange", onVisible);
		document.removeEventListener("keydown", onKey, true);
	};
}
