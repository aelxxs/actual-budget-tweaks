import { spawn, execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chromium } from "@playwright/test";

/**
 * Regenerates the guide screenshots: a throwaway Actual behind the sidecar, a seeded demo budget at
 * a fixed date, then each shot driven and annotated. Needs Docker and `pnpm build`.
 *
 * `--home` makes the home page's hero comparison instead, `--readme` the README's screenshots, and
 * `--store` the Chrome Web Store's (exactly 1280×800, into store/).
 * `--export [file.zip]` saves the README's budget, with its account icons and sidebar shortcuts, for
 * Actual's Import file > Actual, and takes no shots.
 */

const ROOT = resolve(import.meta.dirname, "..");
const OUT = resolve(ROOT, "website/public/images/guides");
const ACTUAL_PORT = 5106;
const SIDECAR_PORT = 3105;
const BASE = `http://localhost:${SIDECAR_PORT}`;
const CONTAINER = "abt-docs-shots";
const IMAGE = `actualbudget/actual-server:${process.env.ACTUAL_TAG ?? "latest"}`;
const PASSWORD = "abt-docs-shots";
const HERO = resolve(ROOT, "website/public/images");
const README_IMAGES = resolve(ROOT, "images");
const STORE_IMAGES = resolve(ROOT, "store");
const TODAY = "2026-06-24";
const BUDGET_TABLE = '[data-testid="budget-table"]';
const INSIGHTS_TABS = "[data-abt-side-drawer-sidebar] .abt-tabs__tab";

// The look ABT is shown in: the settings, built-in Daylight with built-in Midnight
// for dark shots, and the panel widths.
const DEMO = JSON.parse(readFileSync(resolve(ROOT, "scripts/demo-settings.json"), "utf8"));
const LIGHT_THEME = DEMO.settings["theme-auto-light"];
const DARK_THEME = DEMO.settings["theme-auto-dark"];

// The guides show the standard sidebar first, and the shortcuts and add tile they explain.
const SETTINGS = {
	...DEMO.settings,
	"experimental-sidebar-layout-mode": "standard",
	"sidebar-shortcuts-enabled": true,
	"sidebar-shortcuts-add-tile": true,
};

const HOME_SETTINGS = DEMO.settings;

// Dark first, then light, switched live in readmeShots.
const README_SETTINGS = { ...DEMO.settings, "catppuccin-palette": DARK_THEME };

const TEMPLATES = {
	Rent: ["#template 1450", 145000],
	"Renters Insurance": ["#template 18", 1800],
	Utilities: ["#template-1 90", 9000],
	Internet: ["#template-1 60", 6000],
	Groceries: ["#template-2 450", 45000],
	Transport: ["#template-2 160", 16000],
	"Dining Out": ["#template-3 150", 15000],
	Subscriptions: ["#template-3 16", 1600],
	Fun: ["#template-4 60", 6000],
	Shopping: ["#template-4 150", 15000],
	Vacation: ["#template-4 320", 32000],
	"Emergency Fund": ["#template-4 100", 10000],
	Gifts: ["#template-4 40", 4000],
};

// Listed top to bottom. Actual puts a new category first, and keeps the emoji in the name.
const CATEGORIES = {
	Needs: {
		Rent: "🏠",
		"Renters Insurance": "🛡️",
		Utilities: "💡",
		Groceries: "🥑",
		Transport: "🚆",
		Internet: "📶",
	},
	Wants: { "Dining Out": "🍜", Fun: "🍿", Shopping: "🛒", Subscriptions: "📺" },
	Saving: { Savings: "💵", Vacation: "✈️", "Emergency Fund": "⛺", Gifts: "🎁" },
};
const INCOME = { Income: "💰", "Starting Balances": "🏁" };

// `opening` and `monthly` are cents. Everyday Checking gets its history from MONTHLY below.
const ACCOUNTS = [
	{ name: "Everyday Checking", emoji: "🏦" },
	{ name: "Joint Checking", emoji: "👫", opening: 318240, monthly: 12500 },
	{
		name: "Rewards Card",
		emoji: "💳",
		group: "Credit Cards",
		opening: -34012,
		purchases: "everyday",
	},
	{ name: "Travel Card", emoji: "🛫", group: "Credit Cards", opening: -12875, purchases: "travel" },
	{ name: "Store Card", emoji: "🛍️", group: "Credit Cards", opening: -6150, purchases: "store" },
	{ name: "Emergency Savings", emoji: "⛈️", group: "Savings", opening: 1250000, monthly: 25000 },
	{ name: "Vacation Fund", emoji: "🏝️", group: "Savings", opening: 184000, monthly: 15000 },
	{ name: "New Car", emoji: "🚗", group: "Savings", opening: 320000, monthly: 20000 },
	{ name: "Home Repairs", emoji: "🔧", group: "Savings", opening: 96000, monthly: 10000 },
	{ name: "Brokerage", emoji: "📈", offBudget: true, opening: 2850000, monthly: 50000 },
	{ name: "Company RSUs", emoji: "🎁", offBudget: true, opening: 1842000 },
	{ name: "Roth IRA", emoji: "🌱", group: "Retirement", offBudget: true, opening: 3120000 },
	{ name: "401(k)", emoji: "🏛️", group: "Retirement", offBudget: true, opening: 8765000 },
	{ name: "HSA", emoji: "🩺", group: "Retirement", offBudget: true, opening: 642000 },
	{ name: "House", emoji: "🏡", offBudget: true, opening: 36500000 },
];

// [payee, category, cents, day of month]; amounts drift a little each month.
const PURCHASES = {
	everyday: [
		["Sunrise Coffee", "Dining Out", -645, 3],
		["Corner Market", "Groceries", -6418, 6],
		["Fuel Stop", "Transport", -4210, 9],
		["Bright Pharmacy", "Shopping", -1875, 11],
		["Noodle House", "Dining Out", -2940, 14],
		["Bookshop on Main", "Shopping", -2299, 17],
		["Sunrise Coffee", "Dining Out", -590, 19],
		["Corner Market", "Groceries", -5336, 22],
	],
	travel: [
		["Skyline Air", "Vacation", -18420, 7],
		["Harbor Hotel", "Vacation", -12900, 12],
		["City Rideshare", "Transport", -2360, 13],
	],
	store: [
		["Home Goods Depot", "Shopping", -4875, 10],
		["Trailhead Outfitters", "Shopping", -3650, 21],
	],
};

const TICKER = "ACME";
const tool = (url, label, icon, row) => ({
	id: url,
	label,
	icon,
	url,
	type: "tool",
	size: "small",
	row,
});
const SHORTCUTS = [
	{
		id: "rsu",
		label: `${TICKER} RSU`,
		icon: "svg:rsu",
		url: "rsu-tracker",
		type: "widget",
		size: "half",
		row: 0,
		config: { symbol: TICKER, startDate: "2025-03-03", count: "120" },
	},
	tool("calculator", "Calculator", "svg:calc", 0),
	{
		id: "stock",
		label: TICKER,
		icon: "svg:stock",
		url: "stock-tracker",
		type: "widget",
		size: "half",
		row: 1,
		config: { symbol: TICKER },
	},
	tool("currency-converter", "Currency Converter", "svg:convert", 1),
	tool("interest-calculator", "Interest Calculator", "svg:interest", 1),
];

// [payee, category, cents, day of month]; every month from January to June.
const MONTHLY = [
	["Acme Payroll", "Income", 115000, 1],
	["Acme Payroll", "Income", 115000, 15],
	["Maple Street Rentals", "Rent", -145000, 2],
	["Harbor Mutual", "Renters Insurance", -1800, 3],
	["City Power", "Utilities", -8640, 8],
	["StreamBox", "Subscriptions", -1599, 6],
	["Fiberline", "Internet", -6000, 12],
	["Corner Market", "Groceries", -9264, 4],
	["Corner Market", "Groceries", -11237, 11],
	["Corner Market", "Groceries", -8418, 18],
	["Noodle House", "Dining Out", -3250, 9],
	["Metro Transit", "Transport", -7000, 3],
	["Cinema Nine", "Fun", -2800, 20],
];

// What a bank would send on the last day: [account, payee, cents, date]. The Corner Market charge
// on the 22nd is already in the budget, so the import matches it.
const IMPORT = [
	["Rewards Card", "Sunrise Coffee", -645, "2026-06-24"],
	["Rewards Card", "Corner Market", -7126, "2026-06-23"],
	["Rewards Card", "Corner Market", -5558, "2026-06-22"],
	["Rewards Card", "Garden Center", -3840, "2026-06-23"],
	["Rewards Card", "Lakeside Vet", -8900, "2026-06-22"],
	["Everyday Checking", "Fuel Stop", -4380, "2026-06-23"],
	["Everyday Checking", "Acme Expenses", 4200, "2026-06-23"],
	["Travel Card", "City Rideshare", -1840, "2026-06-24"],
];

// Payees that always land in one category, as rules. Added after the earlier shots are taken.
const RULES = {
	"City Power": "Utilities",
	"Corner Market": "Groceries",
	"Sunrise Coffee": "Dining Out",
	"Fuel Stop": "Transport",
};

const pad = (n) => String(n).padStart(2, "0");

function monthlyTransactions() {
	const rows = [];
	for (let month = 1; month <= 6; month++) {
		for (const [payee, category, amount, day] of MONTHLY) {
			const date = `2026-${pad(month)}-${pad(day)}`;
			if (date <= TODAY) {
				rows.push({ payee, category, amount, date, month });
			}
		}
	}
	return rows;
}

function waitForServer(url) {
	return new Promise((done, fail) => {
		let tries = 0;
		const check = async () => {
			try {
				if (!(await fetch(url)).ok) {
					throw new Error("not ready");
				}
				done();
			} catch {
				if (++tries > 90) {
					fail(new Error(`${url} didn't start`));
				} else {
					setTimeout(check, 1000);
				}
			}
		};
		void check();
	});
}

async function startStack() {
	execSync(`docker rm -f ${CONTAINER}`, { stdio: "ignore" });
	execSync(`docker run -d --rm --name ${CONTAINER} -p ${ACTUAL_PORT}:5006 ${IMAGE}`, {
		stdio: "ignore",
	});
	const sidecar = spawn(process.execPath, ["docker/server.ts"], {
		cwd: ROOT,
		stdio: "ignore",
		env: {
			...process.env,
			PORT: String(SIDECAR_PORT),
			ACTUAL_ORIGIN: `http://localhost:${ACTUAL_PORT}`,
			ASSETS_DIR: resolve(ROOT, ".output/chrome-mv3"),
			PACKAGE_JSON_PATH: resolve(ROOT, "package.json"),
		},
	});
	await waitForServer(`http://localhost:${ACTUAL_PORT}`);
	await waitForServer(BASE);
	return () => {
		sidecar.kill();
		execSync(`docker rm -f ${CONTAINER}`, { stdio: "ignore" });
	};
}

/**
 * Loads a page and waits for it to be ready, trying again after a pause when it doesn't come up:
 * a run that reloads Actual many times in a row gets rate-limited (429) and a blank page.
 */
async function visit(page, url, ready) {
	for (let tries = 0; ; tries++) {
		await page.goto(url);
		try {
			await ready().waitFor({ timeout: 15_000 });
			return;
		} catch (error) {
			if (tries === 4) {
				throw error;
			}
			await page.waitForTimeout(15_000);
		}
	}
}

async function createBudget(page) {
	await page.goto(BASE);
	const confirm = page.getByPlaceholder("Confirm password");
	await page.getByPlaceholder("Password", { exact: true }).fill(PASSWORD);
	await confirm.fill(PASSWORD);
	await confirm.press("Enter");
	await page.getByRole("button", { name: "Sign in" }).waitFor();
	const signIn = page.locator('input[type="password"]');
	await signIn.fill(PASSWORD);
	await signIn.press("Enter");
	await page.getByRole("button", { name: "Start budgeting" }).click();
	await page.locator(BUDGET_TABLE).waitFor({ timeout: 30_000 });
	await page.waitForFunction(() => typeof window.$send === "function");
}

/** Everything goes through Actual's own handlers, so the budget is one Actual could have made. */
async function seedBudget(page) {
	const send = (name, args) =>
		page.evaluate(([name, args]) => window.$send(name, args), [name, args]);

	const { grouped } = await send("get-categories");
	const categoryIds = {};
	for (const group of grouped) {
		for (const category of group.categories) {
			categoryIds[category.name] = category.id;
		}
	}
	for (const [groupName, categories] of Object.entries(CATEGORIES)) {
		const groupId = await send("category-group-create", { name: groupName });
		for (const [name, emoji] of Object.entries(categories).reverse()) {
			const label = `${emoji} ${name}`;
			if (categoryIds[name]) {
				await send("category-update", { id: categoryIds[name], name: label });
				await send("category-move", { id: categoryIds[name], groupId, targetId: null });
			} else {
				categoryIds[name] = await send("category-create", { name: label, groupId });
			}
		}
	}
	for (const [name, emoji] of Object.entries(INCOME)) {
		await send("category-update", { id: categoryIds[name], name: `${emoji} ${name}` });
	}
	// Actual's starter budget, now empty apart from what was moved out above.
	for (const group of grouped.filter((g) => !g.is_income)) {
		for (const category of group.categories) {
			if (category.name !== "Savings") {
				await send("category-delete", { id: category.id });
			}
		}
		await send("category-group-delete", { id: group.id });
	}

	const accountIds = {};
	for (const account of ACCOUNTS) {
		accountIds[account.name] = await send("account-create", {
			name: account.name,
			offBudget: !!account.offBudget,
		});
	}

	const groupIds = {};
	const groupSections = {};
	for (const account of ACCOUNTS.filter((a) => a.group)) {
		groupIds[account.group] ??= await send("account-group-create", { name: account.group });
		groupSections[groupIds[account.group]] = account.offBudget ? "offbudget" : "onbudget";
		await send("account-update", {
			id: accountIds[account.name],
			name: account.name,
			account_group_id: groupIds[account.group],
		});
	}

	const payeeIds = {};
	const payee = async (name) => (payeeIds[name] ??= await send("payee-create", { name }));

	const checking = accountIds["Everyday Checking"];
	const added = [
		{
			id: randomUUID(),
			account: checking,
			date: "2026-01-01",
			amount: 420000,
			payee: await payee("Starting Balance"),
			category: categoryIds.Income,
			cleared: true,
			reconciled: true,
		},
	];
	for (const row of monthlyTransactions()) {
		const lastWeek = row.date >= "2026-06-15";
		added.push({
			id: randomUUID(),
			account: checking,
			date: row.date,
			amount: row.amount,
			payee: await payee(row.payee),
			category: categoryIds[row.category],
			cleared: !lastWeek,
			reconciled: row.month < 6,
		});
	}
	for (const account of ACCOUNTS.filter((a) => a.opening)) {
		const category = (amount) => {
			if (account.offBudget) {
				return null;
			}
			return amount > 0 ? categoryIds.Income : categoryIds.Fun;
		};
		const row = (date, amount, name, extra) => ({
			id: randomUUID(),
			account: accountIds[account.name],
			date,
			amount,
			category: category(amount),
			cleared: true,
			reconciled: true,
			name,
			...extra,
		});
		const rows = [row("2025-12-01", account.opening, "Starting Balance")];
		if (account.monthly) {
			for (let month = 1; month <= 6; month++) {
				const name = account.monthly > 0 ? "Monthly Contribution" : "Card Purchases";
				rows.push(row(`2026-${pad(month)}-05`, account.monthly, name));
			}
		}
		for (const [name, categoryName, amount, day] of PURCHASES[account.purchases] ?? []) {
			for (let month = 1; month <= 6; month++) {
				const date = `2026-${pad(month)}-${pad(day)}`;
				if (date <= TODAY) {
					rows.push(
						row(date, amount - month * 37, name, {
							category: categoryIds[categoryName],
							reconciled: month < 6,
						}),
					);
				}
			}
		}
		for (const { name, ...rest } of rows) {
			added.push({ ...rest, payee: await payee(name) });
		}
	}
	await send("transactions-batch-update", { added });

	await send("account-update", {
		id: checking,
		name: "Everyday Checking",
		last_reconciled: String(Date.parse("2026-05-31T12:00:00Z")),
	});
	for (const [name, [note, amount]] of Object.entries(TEMPLATES)) {
		await send("notes-save", { id: categoryIds[name], note });
		for (let month = 1; month <= 5; month++) {
			await send("budget/budget-amount", {
				month: `2026-${pad(month)}`,
				category: categoryIds[name],
				amount,
			});
		}
	}

	// The opening balances count as income: most of it sits in savings, leaving June short.
	await send("budget/budget-amount", {
		month: "2025-12",
		category: categoryIds.Savings,
		amount: 2695500,
	});
	await send("budget/check-templates");

	// Actual's own logo, served by the server under test.
	await send("preferences/save", {
		id: "abt:budget-icon",
		value: JSON.stringify({ type: "url", value: "/apple-touch-icon.png" }),
	});

	const { id: budgetId } = await send("load-prefs");
	const june = (name, date) => added.find((t) => t.payee === payeeIds[name] && t.date === date).id;
	return {
		accountIds,
		budgetId,
		groupSections,
		categoryIds,
		payeeIds,
		cityPower: june("City Power", "2026-06-08"),
		fuelStop: june("Fuel Stop", "2026-06-09"),
	};
}

async function applySettings(page, { accountIds, budgetId, groupSections }, settings, scoped) {
	const icons = Object.fromEntries(
		ACCOUNTS.map((a) => [accountIds[a.name], { type: "emoji", value: a.emoji }]),
	);
	await page.evaluate(
		async ([settings, icons, shortcuts, budgetId, sections, demo, scoped]) => {
			for (const [key, value] of Object.entries(settings)) {
				localStorage.setItem(`local:${key}`, JSON.stringify(value));
				// The budget's synced copy wins over local storage on the next pull.
				await window.$send("preferences/save", { id: `abt:${key}`, value: JSON.stringify(value) });
			}
			localStorage.setItem("local:abt-account-icons", JSON.stringify(icons));
			localStorage.setItem(`local:abt-sidebar-shortcuts:${budgetId}`, JSON.stringify(shortcuts));
			localStorage.setItem(
				`local:experimental-sidebar-group-sections:${budgetId}`,
				JSON.stringify(sections),
			);
			for (const [key, value] of Object.entries(scoped)) {
				localStorage.setItem(`local:${key}:${budgetId}`, JSON.stringify(value));
			}
			// Read straight from the page's storage, like Actual's own sidebar width.
			for (const [key, value] of Object.entries(demo.pageStorage)) {
				localStorage.setItem(key, value);
			}
		},
		[settings, icons, SHORTCUTS, budgetId, groupSections, DEMO, scoped],
	);
	await saveBudgetData(page, { accountIds, groupSections });
}

/** Outlines drawn into the page, so they follow the real elements. Numbered unless `plain`. */
async function annotate(page, marks) {
	const boxes = [];
	for (const mark of marks) {
		const { selector, side, plain } = typeof mark === "string" ? { selector: mark } : mark;
		boxes.push({ ...(await page.locator(selector).first().boundingBox()), side, plain });
	}
	await page.evaluate((boxes) => {
		document.querySelector("[data-docs-marks]")?.remove();
		const layer = document.createElement("div");
		layer.setAttribute("data-docs-marks", "");
		layer.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none";
		document.documentElement.append(layer);
		boxes.forEach((box, i) => {
			const gap = 4;
			const outline = document.createElement("div");
			outline.style.cssText = `position:absolute;left:${box.x - gap}px;top:${box.y - gap}px;
				width:${box.width + gap * 2}px;height:${box.height + gap * 2}px;
				border:2px solid var(--abt-accent);border-radius:8px`;
			layer.append(outline);
			if (box.plain) {
				return;
			}
			const badge = document.createElement("div");
			badge.textContent = String(i + 1);
			const left =
				box.side === "right" ? box.width + gap * 2 - 13 : Math.max(-13, 2 - (box.x - gap));
			const top = Math.max(-13, 2 - (box.y - gap));
			badge.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:24px;height:24px;
				border-radius:50%;background:var(--abt-accent);color:#11111b;font:600 13px/24px system-ui;
				text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.35)`;
			outline.append(badge);
		});
	}, boxes);
}

/** The whole page, or a crop around `around` with room for the callouts' badges. */
async function shot(page, name, around, { room = 24, width, height, cutout = false } = {}) {
	const path = resolve(OUT, `${name}.png`);
	mkdirSync(dirname(path), { recursive: true });
	let clip;
	if (around) {
		const box = await page.locator(around).boundingBox();
		clip = {
			x: box.x - room,
			y: box.y - room,
			width: width ?? box.width + room * 2,
			height: height ?? box.height + room * 2,
		};
	}
	// A cutout hides everything but the element, so the page can stage it on its own background.
	const style = cutout
		? await page.addStyleTag({
				content: `* { visibility: hidden !important; }
					${around}, ${around} *, [data-docs-marks], [data-docs-marks] * {
						visibility: visible !important;
					}
					html, body { background: transparent !important; }`,
			})
		: null;
	await page.screenshot({ path, clip, omitBackground: cutout });
	await style?.evaluate((el) => el.remove());
	console.log(`wrote ${path}`);
}

/** Actual's category column one step wider, which it remembers for the budget. */
async function widenCategories(page) {
	await page.locator(BUDGET_TABLE).waitFor();
	await page.locator(`${BUDGET_TABLE} button[aria-label="Expand"]`).first().click();
	await page.waitForTimeout(500);
}

/** Actual greets a new budget with a toast that would sit over the panel. */
async function dismissWelcome(page) {
	const welcome = page.getByText("Welcome to Actual!");
	try {
		await welcome.waitFor({ timeout: 5000 });
		await page.getByRole("button", { name: "Close" }).first().click();
		await welcome.waitFor({ state: "hidden" });
	} catch {
		// Not every Actual version shows it.
	}
}

async function reconcileShot(page, { accountIds }) {
	await page.goto(`${BASE}/accounts/${accountIds["Everyday Checking"]}`);
	await dismissWelcome(page);
	const button = page.locator("[data-abt-reconcile] button, button[data-abt-reconcile]").first();
	await button.waitFor();
	await button.click();
	const statement = page.getByRole("textbox", { name: "Statement balance" });
	await statement.waitFor();
	await page.waitForFunction(
		() => Number(document.querySelector(".rp__big-input")?.value.replace(/,/g, "")) > 0,
	);
	// The bank has seen the payday and the groceries, but not the cinema trip.
	const cleared = Math.round(Number((await statement.inputValue()).replace(/,/g, "")) * 100);
	await statement.fill(((cleared + 115000 - 8418) / 100).toFixed(2));
	await page.getByRole("button", { name: "Start reconciling" }).click();
	await page.locator(".rp__list").waitFor();
	await page.waitForTimeout(1500);
	const panel = "[data-abt-side-drawer-sidebar]";
	await shot(page, "reconcile-preview", panel, { room: 0, cutout: true });
	await annotate(page, [
		".rp__hero",
		".rp__list",
		".rp__adjust .abt-btn",
		".rp__footer .abt-tone-accent",
	]);
	await shot(page, "reconcile", panel, { room: 0, cutout: true });
}

async function paletteShots(page) {
	await page.goto(`${BASE}/budget`);
	await page.locator(BUDGET_TABLE).waitFor();
	await page.waitForFunction(() => document.querySelector("[data-abt-live-sidebar]"));
	await page.waitForTimeout(1000);
	await page.keyboard.press("Control+k");
	const input = page.locator(".cp-input");
	await input.waitFor();
	await page.waitForTimeout(600);
	const palette = { room: 0, cutout: true };
	await shot(page, "palette", ".cp", palette);

	await input.fill("145.20 * 12");
	await page.waitForTimeout(400);
	await shot(page, "palette-math", ".cp", palette);

	await input.fill("reconcile");
	await page.waitForTimeout(400);
	await shot(page, "palette-tweaks", ".cp", palette);
	await page.keyboard.press("Escape");
}

async function insightsShots(page) {
	await page.setViewportSize({ width: 1400, height: 980 });
	await page.goto(`${BASE}/budget`);
	await page.locator(BUDGET_TABLE).waitFor();
	await page.waitForTimeout(1500);
	await page.keyboard.press("Control+k");
	await page.locator(".cp-input").fill("insights");
	await page.keyboard.press("Enter");
	await page.locator(".abt-tab-overview-toolbar").waitFor();
	await page.waitForTimeout(2500);

	const panel = "[data-abt-side-drawer-sidebar]";
	const options = { room: 0, cutout: true };
	const tab = (name) => page.locator(".abt-tabs__tab", { hasText: name }).click();

	await page.locator(".abt-tab-overview-toolbar button").first().click();
	await page.waitForTimeout(3000);
	await tab("Breakdown");
	await page.waitForTimeout(1500);
	await shot(page, "insights-breakdown", panel, { ...options, height: 640 });

	await tab("Priority plan");
	await page.waitForTimeout(2500);
	await shot(page, "insights-priority", panel, { ...options, height: 640 });

	await tab("Overview");
	await page.waitForTimeout(2500);
	await shot(page, "insights-overview", panel, options);
}

async function sidebarShots(page) {
	const sidebar = "[data-abt-live-sidebar]";
	const open = async () => {
		await page.goto(`${BASE}/budget`);
		await page.locator(BUDGET_TABLE).waitFor();
		await page.locator(sidebar).waitFor();
		await page.waitForTimeout(1500);
	};

	// Tall enough for every account and the footer, in both layouts.
	await page.setViewportSize({ width: 1400, height: 980 });
	await open();
	await shot(page, "sidebar-standard", sidebar, { room: 0 });

	await page.locator(".account", { hasText: "Everyday Checking" }).hover();
	await page.locator(".acard").waitFor();
	await page.waitForTimeout(800);
	await shot(page, "sidebar-hover", ".acard", { room: 0, cutout: true });
	await page.mouse.move(700, 500);

	await page.keyboard.press("Control+k");
	await page.locator(".cp-input").fill("customize sidebar");
	await page.keyboard.press("Enter");
	const panel = ".layer .panel.abt-popover";
	await page.locator(panel).waitFor();
	await page.waitForTimeout(800);
	await shot(page, "sidebar-customize", panel, { room: 0, cutout: true });
	await page.locator(panel).getByRole("button", { name: "Add a shortcut" }).click();
	await page.waitForTimeout(800);
	await shot(page, "sidebar-shortcuts", panel, { room: 0, cutout: true });
	await page.keyboard.press("Escape");
	await page.locator(panel).getByRole("button", { name: "Account groups" }).click();
	await page.waitForTimeout(800);
	await shot(page, "sidebar-groups", panel, { room: 0, cutout: true });
	await page.keyboard.press("Escape");
	await page.keyboard.press("Escape");
	await page.locator(panel).waitFor({ state: "detached" });
	await page.waitForTimeout(400);

	// Live, since settings sync would restore the stored layout on a reload.
	await page.mouse.move(700, 500);
	await page.evaluate(() =>
		window.browser.storage.local.set({ "local:experimental-sidebar-layout-mode": "split" }),
	);
	await page.waitForTimeout(1200);
	await shot(page, "sidebar-split", sidebar, { room: 0 });
	await annotate(page, [{ selector: `${sidebar} .edit-btn`, plain: true }]);
	await shot(page, "sidebar-add-shortcut", sidebar, { room: 0, height: 300 });
	await page.evaluate(() => document.querySelector("[data-docs-marks]")?.remove());

	await page.locator(".rail-foot .rail-icon").last().click();
	await page.locator('[aria-label="Collapse Savings"]').click();
	await page.locator('[aria-label="Collapse Retirement"]').click();
	await page.locator('[aria-label="Rewards Card"]').click();
	await page.mouse.move(1000, 30);
	await page.waitForTimeout(1500);
	await shot(page, "sidebar-rail", sidebar, { room: 0, width: 640, height: 830 });
}

/** June's power bill runs high, and a fuel charge was filed by hand against its rule. */
async function seedInspection(page, { accountIds, categoryIds, payeeIds, cityPower, fuelStop }) {
	const send = (name, args) =>
		page.evaluate(([name, args]) => window.$send(name, args), [name, args]);
	for (const [payee, category] of Object.entries(RULES)) {
		await send("rule-add", {
			stage: null,
			conditionsOp: "and",
			conditions: [{ op: "is", field: "payee", value: payeeIds[payee], type: "id" }],
			actions: [{ op: "set", field: "category", value: categoryIds[category], type: "id" }],
		});
	}
	const schedule = await send("schedule/create", {
		schedule: { name: "Power bill", posts_transaction: false },
		conditions: [
			{ op: "is", field: "payee", value: payeeIds["City Power"] },
			{ op: "is", field: "account", value: accountIds["Everyday Checking"] },
			{ op: "isapprox", field: "amount", value: -8640 },
			{
				op: "isapprox",
				field: "date",
				value: {
					start: "2026-01-08",
					frequency: "monthly",
					patterns: [],
					skipWeekend: false,
					weekendSolveMode: "after",
					endMode: "never",
					endOccurrences: 1,
					endDate: "2026-12-31",
					interval: 1,
				},
			},
		],
	});
	await send("transactions-batch-update", {
		updated: [
			{ id: cityPower, amount: -11740, schedule },
			{ id: fuelStop, category: categoryIds.Fun },
		],
	});
}

async function inspectorShots(page, seeded) {
	await seedInspection(page, seeded);
	const panel = "[data-abt-side-drawer-sidebar]";
	const options = { room: 0, cutout: true };
	const inspect = async (account, id) => {
		await visit(page, `${BASE}/accounts/${seeded.accountIds[account]}`, () =>
			page.getByRole("button", { name: "Inspect" }),
		);
		await page.getByRole("button", { name: "Inspect" }).click();
		await page.locator(panel).waitFor();
		await page.locator(`[data-focus-key="${id}"] [data-testid="select"]`).click();
		await page.locator(".summary").waitFor();
		await page.mouse.move(700, 30);
		await page.waitForTimeout(1500);
	};

	await page.setViewportSize({ width: 1400, height: 760 });
	await inspect("Everyday Checking", seeded.cityPower);
	// Actual works out the next date in its worker, which runs on the real clock, not the fixed one.
	await page.locator(".schedule__next").evaluate((el) => (el.textContent = "next Jul 8"));
	await shot(page, "inspector", panel, options);
	await inspect("Rewards Card", seeded.fuelStop);
	await shot(page, "inspector-rules", panel, { ...options, height: 420 });
	await page.getByRole("button", { name: "Inspect" }).click();
}

async function recapShots(page, { accountIds }) {
	const send = (name, args) =>
		page.evaluate(([name, args]) => window.$send(name, args), [name, args]);
	// Tall enough for every account's list above the footer.
	await page.setViewportSize({ width: 1400, height: 1100 });
	await visit(page, `${BASE}/budget`, () => page.locator(BUDGET_TABLE));
	await page.waitForTimeout(1500);

	const result = { added: [], matched: [], failed: [] };
	for (const account of new Set(IMPORT.map(([name]) => name))) {
		const { added, updated } = await send("transactions-import", {
			accountId: accountIds[account],
			isPreview: false,
			transactions: IMPORT.filter(([name]) => name === account).map(
				([, payee, amount, date], i) => ({
					date,
					amount,
					payee_name: payee,
					imported_payee: payee,
					imported_id: `docs-${account}-${i}`,
				}),
			),
		});
		result.added.push(...added);
		result.matched.push(...updated);
	}
	// Actual raises this from its store after a sync; a direct import doesn't reach the store.
	await page.evaluate(
		(detail) => document.dispatchEvent(new CustomEvent("abt:api:imported", { detail })),
		JSON.stringify(result),
	);

	const review = page.getByRole("button", { name: "Review", exact: true });
	await review.waitFor();
	await page.waitForTimeout(800);
	const toast = page.getByText("Imported 7 transactions");
	await toast.evaluate((el) => {
		el.closest('[role="alert"], [data-abt-toast]')?.setAttribute("data-docs-toast", "");
	});
	await shot(page, "recap-toast", "[data-docs-toast]", { room: 0, cutout: true });
	await review.click();
	const panel = "[data-abt-side-drawer-sidebar]";
	await page.getByText("Needs a category").waitFor();
	await page.waitForTimeout(1200);
	await page.getByRole("button", { name: /^Category for Garden Center/ }).click();
	await page.getByLabel("Search categories").fill("Fun");
	await page.getByRole("option", { name: /Fun/ }).first().click();
	await page.waitForTimeout(800);
	await shot(page, "recap", panel, { room: 0, cutout: true });
}

/** The same budget with ABT and, with its files blocked, without. */
/** A car loan of its own, made here so the other shots' sidebars stay as they are. */
async function loanShot(page, { budgetId }) {
	const plan = {
		rate: 0.059,
		daycount: "monthly",
		interestDay: 1,
		payment: 480,
		paymentDay: 15,
		interestPayee: "Lender",
	};
	const id = await page.evaluate(
		async ([plan, budgetId]) => {
			const send = window.$send;
			const loan = await send("account-create", { name: "Car Loan", offBudget: true });
			const lender = await send("payee-create", { name: "Lender" });
			const payment = await send("payee-create", { name: "Car Payment" });
			const row = (date, amount, payee) => ({
				id: crypto.randomUUID(),
				account: loan,
				date,
				amount,
				payee,
				cleared: true,
			});
			let balance = -2240000;
			const added = [row("2025-06-01", balance, lender)];
			for (let i = 1; i <= 12; i++) {
				const month = new Date(Date.UTC(2025, 5 + i, 1)).toISOString().slice(0, 7);
				const interest = Math.round((balance * plan.rate) / 12);
				added.push(row(`${month}-01`, interest, lender));
				balance += interest;
				if (`${month}-15` <= "2026-06-24") {
					added.push(row(`${month}-15`, plan.payment * 100, payment));
					balance += plan.payment * 100;
				}
			}
			await send("transactions-batch-update", { added });
			const plans = JSON.stringify({ [loan]: plan });
			localStorage.setItem(`local:loan-payoff-plans:${budgetId}`, plans);
			await send("preferences/save", { id: "abt:loan-payoff-plans", value: plans });
			localStorage.setItem("local:loan-payoff", "true");
			await send("preferences/save", { id: "abt:loan-payoff", value: "true" });
			return loan;
		},
		[plan, budgetId],
	);
	const button = () => page.getByRole("button", { name: "Payoff", exact: true });
	await visit(page, `${BASE}/accounts/${id}`, button);
	await button().click();
	await page.locator(".lp figure.pc").waitFor();
	await page.mouse.move(700, 30);
	await page.waitForTimeout(800);
	const panel = "[data-abt-side-drawer-sidebar]";
	await shot(page, "loan-payoff-preview", panel, { room: 0, cutout: true, height: 690 });
	await annotate(page, [".lp__hero", ".lp__progress", ".lp__chart", ".lp__next"]);
	await shot(page, "loan-payoff", panel, { room: 0, cutout: true, height: 690 });
}

async function heroShots(page) {
	await page.setViewportSize({ width: 1500, height: 853 });
	const open = async () => {
		await visit(page, `${BASE}/budget`, () => page.locator(BUDGET_TABLE));
		await dismissWelcome(page);
		await page.waitForTimeout(2000);
	};
	const insights = async () => {
		await page.keyboard.press("Control+k");
		await page.locator(".cp-input").fill("insights");
		await page.keyboard.press("Enter");
		await page.locator(INSIGHTS_TABS).first().waitFor();
		await page.mouse.move(700, 20);
		await dismissWelcome(page);
		await page.waitForTimeout(3000);
	};
	await open();
	await insights();
	await page.screenshot({ path: resolve(HERO, "hero-abt.png") });

	await page.route("**/abt/**", (route) => route.abort());
	await open();
	await page.mouse.move(700, 20);
	await page.waitForTimeout(800);
	await page.screenshot({ path: resolve(HERO, "hero-actual.png") });
	await page.unroute("**/abt/**");

	await featureShots(page, { open, insights });
}

/** The landing page's feature cards: Insights, the calendar, the sidebar and the Tweaks settings. */
async function featureShots(page, { open, insights }) {
	const dir = resolve(HERO, "features");
	mkdirSync(dir, { recursive: true });
	await open();
	// A strip of the budget beside it, so the dark sidebar has an edge against the card.
	const sidebar = await page.locator("[data-abt-live-sidebar]").boundingBox();
	await page.screenshot({
		path: resolve(dir, "sidebar.png"),
		clip: { x: sidebar.x, y: sidebar.y, width: sidebar.width + 48, height: 560 },
	});

	await insights();
	await page
		.locator("[data-abt-side-drawer-sidebar]")
		.screenshot({ path: resolve(dir, "insights.png") });

	await page.keyboard.press("Control+k");
	await page.locator(".cp-input").fill("spending calendar");
	await page.keyboard.press("Enter");
	await page.locator(".cal-page").waitFor();
	await page.mouse.move(700, 20);
	await page.waitForTimeout(2000);
	await page.locator(".cal-page").screenshot({ path: resolve(dir, "calendar.png") });

	const tweaks = page.locator("[data-abt-tweaks-host]");
	await visit(page, `${BASE}/settings/general#tweaks`, () => tweaks);
	await page.waitForTimeout(1500);
	const box = await tweaks.boundingBox();
	// Some of the page around it, so its header isn't flush with the image's edge.
	const margin = 20;
	await page.screenshot({
		path: resolve(dir, "tweaks.png"),
		clip: {
			x: box.x - margin,
			y: box.y - margin,
			width: box.width + margin * 2,
			height: Math.min(box.height, 560) + margin,
		},
	});
}

/** Dark, then light, in one session: settings sync would undo the theme change on a reload. */
async function readmeShots(page, seeded) {
	await page.setViewportSize({ width: 1512, height: 865 });
	await page.goto(`${BASE}/budget`);
	await page.locator(BUDGET_TABLE).waitFor();
	await page.waitForTimeout(1500);
	await seedInspection(page, seeded);
	await page.goto(`${BASE}/budget`);
	await page.locator(BUDGET_TABLE).waitFor();
	await page.addStyleTag({ content: '[role="alert"] { display: none !important; }' });
	await page.waitForTimeout(1500);

	const input = page.locator(".cp-input");
	const snap = async (name) => {
		await page.mouse.move(800, 20);
		await page.waitForTimeout(2500);
		await page.screenshot({ path: resolve(README_IMAGES, `${name}.png`) });
		console.log(`wrote ${name}`);
	};

	const calendar = async () => {
		await page.keyboard.press("Control+k");
		await input.fill("spending calendar");
		await page.keyboard.press("Enter");
		await page.locator(".cal-page").waitFor();
	};

	const openInsights = async () => {
		if (await page.locator(INSIGHTS_TABS).count()) {
			return;
		}
		await page.keyboard.press("Control+k");
		await input.fill("insights");
		await page.keyboard.press("Enter");
		await page.locator(INSIGHTS_TABS).first().waitFor();
	};
	await openInsights();
	await snap("budget-dark");
	await calendar();
	await snap("calendar-dark");

	// Both themes are named Daylight (Studio), so it's switched by id rather than from the palette.
	// The theme applies when it's picked in the UI or pulled from the budget, so every synced copy
	// (shared, and this user's own) is set, then pulled.
	await page.evaluate(async (id) => {
		const prefs = await window.$send("preferences/get");
		const keys = Object.keys(prefs).filter((k) => /^abt:(.+:)?catppuccin-palette$/.test(k));
		for (const key of new Set([...keys, "abt:catppuccin-palette"])) {
			await window.$send("preferences/save", { id: key, value: JSON.stringify(id) });
		}
		await window.browser.storage.local.set({ "local:catppuccin-palette": id });
	}, LIGHT_THEME);
	await page.goto(`${BASE}/budget`);
	await page.locator(BUDGET_TABLE).waitFor();
	await page.addStyleTag({ content: '[role="alert"] { display: none !important; }' });
	await page.waitForTimeout(1500);
	await openInsights();
	await snap("budget-light");
	await calendar();
	await snap("calendar-light");
}

/** The store's screenshots: at its one size, in Daylight, one page or panel each. */
async function storeShots(page) {
	await page.setViewportSize({ width: 1280, height: 800 });
	mkdirSync(STORE_IMAGES, { recursive: true });
	const input = page.locator(".cp-input");
	const hideAlerts = () =>
		page.addStyleTag({ content: '[role="alert"] { display: none !important; }' });
	const budget = async () => {
		await page.goto(`${BASE}/budget`);
		await page.locator(BUDGET_TABLE).waitFor();
		await dismissWelcome(page);
		await hideAlerts();
		await page.waitForTimeout(1500);
	};
	const run = async (command, ready) => {
		await page.keyboard.press("Control+k");
		await input.fill(command);
		await page.keyboard.press("Enter");
		await page.locator(ready).first().waitFor();
	};
	const snap = async (name) => {
		await page.mouse.move(640, 10);
		await page.waitForTimeout(2500);
		const path = resolve(STORE_IMAGES, `${name}.png`);
		await page.screenshot({ path });
		console.log(`wrote ${path}`);
	};

	// With a panel open, the full sidebar leaves too little room for the summary cards in a row.
	const collapse = (on) =>
		page.evaluate((on) => localStorage.setItem("abt-sidebar-collapsed", String(on)), on);
	await collapse(true);
	await budget();
	await run("insights", INSIGHTS_TABS);
	await snap("1-budget");
	await collapse(false);

	await budget();
	await run("spending calendar", ".cal-page");
	await snap("2-calendar");

	await run("graph", ".gv");
	await snap("3-graph");

	await collapse(true);
	await budget();
	await run("create theme", ".studio");
	// The studio starts from Midnight; the store is shown in Daylight throughout.
	await page.locator('.studio .preset[title="Start from Daylight"]').click();
	await snap("4-theme-studio");
	await collapse(false);

	await page.goto(`${BASE}/settings/general#tweaks`);
	await page.locator(".settings-page").waitFor();
	await hideAlerts();
	await snap("5-tweaks");

	await promoTiles(page);
}

/** The store's promo tiles: real cards from the budget in Daylight, at double resolution. */
async function promoTiles(page) {
	const icon = readFileSync(resolve(ROOT, "public/icon.svg"), "utf8");

	await page.evaluate(() => localStorage.setItem("abt-sidebar-collapsed", "true"));
	await page.goto(`${BASE}/budget`);
	await page.locator(BUDGET_TABLE).waitFor();
	await page.addStyleTag({ content: '[role="alert"] { display: none !important; }' });
	await page.keyboard.press("Control+k");
	await page.locator(".cp-input").fill("insights");
	await page.keyboard.press("Enter");
	await page.locator('.abt-card-slot[data-card="trend"]').waitFor();
	await page.mouse.move(640, 10);
	await page.waitForTimeout(3000);

	const colors = await page.evaluate(() => {
		const style = getComputedStyle(document.documentElement);
		const read = (name) => style.getPropertyValue(name).trim();
		return {
			ink: read("--color-pageText"),
			accent: read("--color-sidebarItemAccentSelected"),
			muted: read("--color-pageTextSubdued"),
		};
	});

	// Sharp when shown at their own size or a little larger.
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("Emulation.setDeviceMetricsOverride", {
		width: 1280,
		height: 800,
		deviceScaleFactor: 2,
		mobile: false,
	});
	await page.waitForTimeout(1000);
	const crop = async (selector, hasText) => {
		const el = page.locator(selector, hasText ? { hasText } : {}).first();
		const { width, height } = await el.boundingBox();
		const data = (await el.screenshot()).toString("base64");
		return { ratio: height / width, src: `data:image/png;base64,${data}` };
	};
	const cards = {
		toBudget: await crop("[data-abt-to-budget-note]"),
		spent: await crop(".sr__card", /spent/i),
		ahead: await crop(".sr__card", /next month|covered/i),
		// The cards alone: their headings would bring the panel's background with them.
		month: await crop('.abt-card-slot[data-card="this-month"] .card'),
		trend: await crop('.abt-card-slot[data-card="trend"] .card'),
	};
	await cdp.send("Emulation.clearDeviceMetricsOverride");
	await cdp.detach();
	const img = ({ src }, width) => `<img src="${src}" style="width:${width}px">`;

	// Two columns ending on the same line: the summary cards share one width, sized to match the
	// height of the Insights cards beside them.
	const GAP = 18;
	const right = 440;
	const height = right * (cards.month.ratio + cards.trend.ratio) + GAP;
	const left = (height - GAP * 2) / (cards.toBudget.ratio + cards.spent.ratio + cards.ahead.ratio);

	const base = `
		* { box-sizing: border-box; margin: 0; }
		html, body { width: 100%; height: 100%; }
		body {
			display: flex; align-items: center; overflow: hidden;
			/* Darker than the cards, so they stand out when the tile is shown small. */
			background: color-mix(in srgb, ${colors.accent} 9%, #d9dce3); color: ${colors.ink};
			font-family: -apple-system, system-ui, sans-serif;
		}
		.icon svg { display: block; width: 100%; height: 100%; }
		.for { color: ${colors.accent}; font-weight: 500; }
		.name { font-weight: 800; letter-spacing: -0.03em; line-height: 1; }
		.muted { color: ${colors.muted}; }
		img {
			display: block; border-radius: 10px;
			box-shadow: 0 6px 20px rgba(30, 25, 60, 0.12), 0 1px 3px rgba(30, 25, 60, 0.1);
		}
	`;
	const tile = async (name, width, height, html) => {
		await page.setViewportSize({ width, height });
		await page.setContent(`<style>${base}</style>${html}`);
		await page.waitForTimeout(300);
		const path = resolve(STORE_IMAGES, `${name}.png`);
		await page.screenshot({ path });
		console.log(`wrote ${path}`);
	};

	await tile(
		"promo-marquee",
		1400,
		560,
		`<style>
			body { padding-left: 88px; gap: 56px; }
			.text { flex: 0 0 420px; }
			.icon { width: 88px; height: 88px; margin-bottom: 36px; }
			.for { font-size: 26px; margin-bottom: 6px; }
			.name { font-size: 78px; margin-bottom: 22px; }
			.line { font-size: 24px; line-height: 1.35; margin-bottom: 28px; }
			.small { font-size: 16px; }
			.cards { display: flex; gap: ${GAP}px; }
			.col { display: flex; flex-direction: column; gap: ${GAP}px; }
		</style>
		<div class="text">
			<div class="icon">${icon}</div>
			<div class="for">Actual Budget</div>
			<div class="name">Tweaks</div>
			<div class="line">Themes, insights and a redesigned budget page</div>
			<div class="small muted">Unofficial · works with your Actual server</div>
		</div>
		<div class="cards">
			<div class="col">
				${img(cards.toBudget, left)}${img(cards.spent, left)}${img(cards.ahead, left)}
			</div>
			<div class="col">${img(cards.month, right)}${img(cards.trend, right)}</div>
		</div>`,
	);

	await tile(
		"promo-small",
		440,
		280,
		`<style>
			body { padding-left: 32px; gap: 24px; }
			.text { flex: 0 0 168px; }
			.icon { width: 64px; height: 64px; margin-bottom: 18px; }
			.for { font-size: 16px; margin-bottom: 4px; }
			.name { font-size: 44px; }
			/* From the top edge down, running off the bottom rather than the top. */
			.cards { display: flex; flex-direction: column; gap: 12px; align-self: flex-start; padding-top: 28px; }
		</style>
		<div class="text">
			<div class="icon">${icon}</div>
			<div class="for">Actual Budget</div>
			<div class="name">Tweaks</div>
		</div>
		<div class="cards">${img(cards.toBudget, 240)}${img(cards.trend, 240)}</div>`,
	);
}

/** The savings budget left unassigned, which Months ahead counts towards the months after June. */
async function fundAhead(page, { categoryIds }) {
	await page.evaluate(
		(category) => window.$send("budget/budget-amount", { month: "2025-12", category, amount: 0 }),
		categoryIds.Savings,
	);
}

/** Enough left in savings for every template, so the hero isn't a month of overspending. */
async function fundJune(page, { categoryIds }) {
	const send = (name, args) =>
		page.evaluate(([name, args]) => window.$send(name, args), [name, args]);
	await send("budget/budget-amount", {
		month: "2025-12",
		category: categoryIds.Savings,
		amount: 2569000,
	});
	for (const [name, [, amount]] of Object.entries(TEMPLATES)) {
		await send("budget/budget-amount", { month: "2026-06", category: categoryIds[name], amount });
	}
}

const home = process.argv.includes("--home");
const readme = process.argv.includes("--readme");
const store = process.argv.includes("--store");
const exportAt = process.argv.indexOf("--export");
const exportPath =
	exportAt === -1
		? null
		: resolve(
				process.argv[exportAt + 1]?.endsWith(".zip")
					? process.argv[exportAt + 1]
					: "abt-demo-budget.zip",
			);
const stop = await startStack();
const browser = await chromium.launch();
try {
	const context = await browser.newContext({
		viewport: { width: 1400, height: 860 },
		// The store takes its exact size in pixels, not a sharper double.
		deviceScaleFactor: store ? 1 : 2,
		colorScheme: "light",
		// A service worker's requests would get past the route that blocks ABT's files.
		serviceWorkers: home ? "block" : "allow",
	});
	const page = await context.newPage();
	// Fixed prices, so the stock tiles don't change between runs.
	await page.route("**/abt-api/yahoo-chart/**", (route) => {
		const grant = route.request().url().includes("period1");
		return route.fulfill({
			json: {
				chart: {
					result: [
						{
							meta: { regularMarketPrice: 184.32, chartPreviousClose: 181.1 },
							indicators: { quote: [{ close: [grant ? 142.5 : 184.32] }] },
						},
					],
				},
			},
		});
	});
	await page.clock.setFixedTime(new Date(`${TODAY}T12:00:00`));
	await createBudget(page);
	const seeded = await seedBudget(page);
	if (exportPath) {
		await fundJune(page, seeded);
		await seedInspection(page, seeded);
		// Only the budget's own data; look-and-feel settings would follow the budget into the
		// importer's ABT.
		await saveBudgetData(page, seeded);
		await exportBudget(page, exportPath);
	} else {
		await shoot(page, seeded);
	}
} finally {
	await browser.close();
	stop();
}

/**
 * Saves the budget's ABT data (icons, shortcuts, group sections) into its prefs, under the keys
 * ABT syncs them with. Saved directly rather than by ABT on a reload, which can drop unwritten saves.
 */
async function saveBudgetData(page, { accountIds, groupSections }) {
	const icons = Object.fromEntries(
		ACCOUNTS.map((a) => [accountIds[a.name], { type: "emoji", value: a.emoji }]),
	);
	const prefs = {
		"abt:abt-account-icons": icons,
		"abt:abt-sidebar-shortcuts": SHORTCUTS,
		"abt:experimental-sidebar-group-sections": groupSections,
	};
	await page.evaluate(async (prefs) => {
		for (const [id, value] of Object.entries(prefs)) {
			await window.$send("preferences/save", { id, value: JSON.stringify(value) });
		}
	}, prefs);
}

/** Actual's own export, as Settings > Export data makes it. */
async function exportBudget(page, path) {
	const base64 = await page.evaluate(async () => {
		const { data, error } = await window.$send("export-budget");
		if (error || !data) {
			throw new Error(`export-budget failed: ${error ?? "no data"}`);
		}
		let binary = "";
		for (const byte of new Uint8Array(data)) {
			binary += String.fromCharCode(byte);
		}
		return btoa(binary);
	});
	writeFileSync(path, Buffer.from(base64, "base64"));
	console.log(`Saved ${path}`);
}

async function shoot(page, seeded) {
	if (home || readme || store) {
		await fundJune(page, seeded);
	}
	// The store and home page show it covered ahead, not a nearly empty next month.
	if (store || home) {
		await fundAhead(page, seeded);
	}
	// The guides keep Insights' default cards: their overview shows the automations strip.
	await applySettings(
		page,
		seeded,
		readme ? README_SETTINGS : home || store ? HOME_SETTINGS : SETTINGS,
		readme || home || store ? DEMO.budgetScoped : {},
	);
	await page.reload();
	await page.waitForFunction(() => typeof window.$send === "function");
	await widenCategories(page);
	if (home) {
		await heroShots(page);
	} else if (readme) {
		await readmeShots(page, seeded);
	} else if (store) {
		await storeShots(page);
	} else {
		await reconcileShot(page, seeded);
		await paletteShots(page);
		await insightsShots(page);
		await sidebarShots(page);
		await inspectorShots(page, seeded);
		await recapShots(page, seeded);
		await loanShot(page, seeded);
	}
}
