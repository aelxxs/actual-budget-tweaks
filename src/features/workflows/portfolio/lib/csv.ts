import type {
	Allocation,
	Asset,
	AssetType,
	Owner,
	PortfolioAccount,
	PortfolioData,
	Transaction,
} from "./types";

/**
 * Assets and transactions as CSV files a spreadsheet can edit. Rows keep the record's ID, so an
 * edited file changes what's there instead of adding it again.
 */

type Mark = "." | ",";
type Row = Record<string, string>;

const UNASSIGNED = "Unassigned";
const ASSET_TYPES: AssetType[] = ["etf", "share", "fund", "bond", "crypto", "other"];

const ASSET_COLUMNS = [
	"ID",
	"Name",
	"Asset type",
	"Symbol",
	"ISIN",
	"Exchange",
	"Currency",
	"Price",
	"Price date",
	"Rate date",
	"Archived",
];
const TX_COLUMNS = [
	"ID",
	"Date",
	"Settlement date",
	"Type",
	"Asset",
	"Symbol",
	"ISIN",
	"Account",
	"Quantity",
	"Price per unit",
	"Currency",
	"Brokerage fee",
	"Stock-exchange tax",
	"Other cost",
	"Other cost label",
	"Owners",
	"Reference",
	"Notes",
];
/** Names the portfolio currency, since rates into another one would be wrong. */
const rateColumn = (base: string) => `Rate to ${base}`;

/** Where decimals are written with a comma, spreadsheets expect semicolons between columns. */
function write(columns: string[], rows: Row[], mark: Mark): string {
	const separator = mark === "," ? ";" : ",";
	const cell = (text: string) =>
		/[",;\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
	const lines = [columns, ...rows.map((row) => columns.map((column) => row[column] ?? ""))];
	// The byte order mark makes Excel read accents correctly.
	return `\uFEFF${lines.map((line) => line.map(cell).join(separator)).join("\r\n")}\r\n`;
}

const number = (value: number, mark: Mark) => String(value).replace(".", mark);

export function assetsCsv({ assets }: PortfolioData, base: string, mark: Mark): string {
	const rows = assets.map((asset) => ({
		ID: asset.id,
		Name: asset.name,
		"Asset type": asset.type,
		Symbol: asset.symbol,
		ISIN: asset.isin,
		Exchange: asset.exchange,
		Currency: asset.currency,
		Price: number(asset.price, mark),
		"Price date": asset.priceDate,
		[rateColumn(base)]: number(asset.rate, mark),
		"Rate date": asset.rateDate,
		Archived: asset.archived ? "yes" : "no",
	}));
	return write([...ASSET_COLUMNS, rateColumn(base)], rows, mark);
}

export function transactionsCsv(data: PortfolioData, base: string, mark: Mark): string {
	const ownerName = (id: string) =>
		data.owners.find((owner) => owner.id === id)?.name ?? UNASSIGNED;
	const owners = ({ allocations }: Transaction) =>
		allocations.length === 1
			? ownerName(allocations[0].ownerId)
			: allocations
					.map((part) => `${ownerName(part.ownerId)}: ${number(part.quantity, mark)}`)
					.join(" | ");
	const rows = [...data.transactions]
		.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)
		.map((tx) => {
			const asset = data.assets.find((a) => a.id === tx.assetId);
			return {
				ID: tx.id,
				Date: tx.date,
				"Settlement date": tx.settlementDate,
				Type: tx.side,
				Asset: asset?.name ?? "",
				Symbol: asset?.symbol ?? "",
				ISIN: asset?.isin ?? "",
				Account: data.accounts.find((a) => a.id === tx.accountId)?.name ?? "",
				Quantity: number(tx.quantity, mark),
				"Price per unit": number(tx.unitPrice, mark),
				Currency: tx.currency,
				[rateColumn(base)]: number(tx.rate, mark),
				"Brokerage fee": number(tx.costs.brokerage, mark),
				"Stock-exchange tax": number(tx.costs.tax, mark),
				"Other cost": number(tx.costs.other, mark),
				"Other cost label": tx.costs.otherLabel,
				Owners: owners(tx),
				Reference: tx.reference,
				Notes: tx.notes,
			};
		});
	return write([...TX_COLUMNS, rateColumn(base)], rows, mark);
}

/** Splits CSV text into rows of cells with the line each starts on, quoted cells included. */
function split(text: string, separator: string): { line: number; cells: string[] }[] {
	const rows: { line: number; cells: string[] }[] = [];
	let line = 1;
	let row = { line, cells: [] as string[] };
	let cell = "";
	let quoted = false;
	const endRow = () => {
		row.cells.push(cell.trim());
		if (row.cells.some(Boolean)) {
			rows.push(row);
		}
		cell = "";
		row = { line, cells: [] };
	};
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === "\n") {
			line++;
		}
		if (quoted) {
			if (char !== '"') {
				cell += char;
			} else if (text[i + 1] === '"') {
				cell += char;
				i++;
			} else {
				quoted = false;
			}
		} else if (char === '"' && !cell.trim()) {
			cell = "";
			quoted = true;
		} else if (char === separator) {
			row.cells.push(cell.trim());
			cell = "";
		} else if (char === "\n") {
			endRow();
		} else {
			cell += char;
		}
	}
	endRow();
	return rows;
}

export interface ParsedFile {
	name: string;
	kind: "assets" | "transactions";
	/** The currency its rates are into, if it has any. */
	currency: string | null;
	/** Day-first dates are only clear where semicolons separate the columns. */
	dayFirst: boolean;
	rows: { line: number; cells: Row }[];
}

/** Reads a file by its header, or null if it's neither assets nor transactions. */
export function parseFile(name: string, content: string): ParsedFile | null {
	const text = content.replace(/^\uFEFF/, "");
	const firstLine = text.slice(0, text.search(/\r?\n|$/));
	const count = (separator: string) => firstLine.split(separator).length;
	const separator = [";", "\t"].find((s) => count(s) > count(",")) ?? ",";
	const [header, ...rest] = split(text, separator);
	if (!header) {
		return null;
	}
	const columns = header.cells.map((cell) => cell.toLowerCase());
	const has = (...names: string[]) => names.every((n) => columns.includes(n));
	const kind = has("date", "type", "asset", "quantity")
		? "transactions"
		: has("name", "currency")
			? "assets"
			: null;
	if (!kind) {
		return null;
	}
	const rate = columns.find((column) => /^rate to [a-z]{3}$/.test(column));
	return {
		name,
		kind,
		currency: rate ? rate.slice(-3).toUpperCase() : null,
		dayFirst: separator === ";",
		rows: rest.map(({ line, cells }) => ({
			line,
			cells: Object.fromEntries(
				columns.flatMap((column, i) =>
					column ? [[column === rate ? "rate" : column, cells[i] ?? ""]] : [],
				),
			),
		})),
	};
}

/** A cell's number. There's no grouping in these files, so any one mark is the decimal mark. */
function readNumber(text: string): number | null {
	const value = /^\d+([.,]\d+)?(e[+-]?\d+)?$/i.test(text) ? Number(text.replace(",", ".")) : NaN;
	return Number.isFinite(value) ? value : null;
}

/** A cell's date as YYYY-MM-DD, also from how a spreadsheet may have rewritten it. */
function readDate(text: string, dayFirst: boolean): string | null {
	const european = dayFirst ? /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text) : null;
	const date = european
		? `${european[3]}-${european[2].padStart(2, "0")}-${european[1].padStart(2, "0")}`
		: text;
	const time = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date) : NaN;
	// 31 February parses as a day in March.
	return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date) ? date : null;
}

export interface ImportPlan {
	/** The portfolio currency the rates are into. */
	currency: string;
	owners: Owner[];
	accounts: PortfolioAccount[];
	/** Only those that are new or changed. */
	assets: Asset[];
	transactions: Transaction[];
	added: { assets: number; transactions: number };
	/** Rows that match what's already there. */
	unchanged: number;
	problems: string[];
	/** Where each transaction came from, to point at it. */
	source: Map<string, string>;
}

interface Context {
	base: string;
	newId: () => string;
	now: number;
	actualAccounts: { id: string; name: string; closed: boolean }[];
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Works out what importing `files` changes. Nothing may be saved while there are problems. */
export function planImport(files: ParsedFile[], data: PortfolioData, context: Context): ImportPlan {
	const plan: ImportPlan = {
		currency: context.base,
		owners: [],
		accounts: [],
		assets: [],
		transactions: [],
		added: { assets: 0, transactions: 0 },
		unchanged: 0,
		problems: [],
		source: new Map(),
	};
	const currencies = new Set(files.flatMap((file) => file.currency ?? []));
	if (currencies.size === 1 && !data.currency) {
		[plan.currency] = currencies;
	}
	const base = plan.currency;
	for (const currency of currencies) {
		if (currency !== base) {
			plan.problems.push(
				`The exchange rates are to ${currency}, but this portfolio is in ${base}.`,
			);
		}
	}
	if (plan.problems.length) {
		return plan;
	}

	const assets = new Map(data.assets.map((asset) => [asset.id, asset]));
	const owners = [...data.owners];
	const accounts = [...data.accounts];
	const seen = new Set<string>();

	/** Reads one row's cells, noting what's wrong with them. */
	function reader(file: ParsedFile, line: number, cells: Row) {
		const where = `${file.name}, line ${line}`;
		let ok = true;
		const fail = (message: string) => {
			ok = false;
			plan.problems.push(`${where}: ${message}`);
		};
		// A column that isn't in the file leaves what's saved alone.
		const text = (column: string, saved = "") => cells[column] ?? saved;
		const id = text("id");
		if (id && !/^[\w-]+$/.test(id)) {
			fail(`"${id}" isn't a valid ID. Leave it empty for something new.`);
		} else if (id && seen.has(`${file.kind} ${id}`)) {
			fail("this ID is used twice. Leave it empty for something new.");
		}
		seen.add(`${file.kind} ${id}`);
		return {
			where,
			id,
			ok: () => ok,
			fail,
			text,
			amount(column: string, label: string, saved = 0): number {
				const cell = cells[column];
				if (cell === undefined) {
					return saved;
				}
				const value = cell ? readNumber(cell) : 0;
				if (value === null) {
					fail(`"${cell}" isn't a ${label}. Write it without spaces, signs or thousands marks.`);
				}
				return value ?? 0;
			},
			date(column: string, saved = ""): string {
				const cell = cells[column];
				if (!cell) {
					return cell ?? saved;
				}
				const value = readDate(cell, file.dayFirst);
				if (value === null) {
					fail(`"${cell}" isn't a date like 2026-01-31.`);
				}
				return value ?? "";
			},
			currency(saved: string): string {
				const code = text("currency", saved).toUpperCase() || saved;
				if (!/^[A-Z]{3}$/.test(code)) {
					fail(`"${code}" isn't a currency code like EUR.`);
				}
				return code;
			},
			rate(currency: string, saved: number): number {
				if (currency === base) {
					return 1;
				}
				const value = this.amount("rate", "rate", saved);
				if (ok && !value) {
					fail(
						`an amount in ${currency} needs an exchange rate, in a "${rateColumn(base)}" column.`,
					);
				}
				return value;
			},
		};
	}
	type Reader = ReturnType<typeof reader>;

	function readAsset(row: Reader): void {
		const name = row.text("name");
		const symbol = row.text("symbol");
		// Without a known ID, the same symbol or else the same name is the same asset.
		const known = row.id ? data.assets : [...assets.values()];
		const saved =
			assets.get(row.id) ??
			known.find((a) => symbol && same(a.symbol, symbol)) ??
			known.find((a) => same(a.name, name) && (!symbol || !a.symbol));
		const type = row.text("asset type", saved?.type ?? "other").toLowerCase() || "other";
		const assetType = ASSET_TYPES.find((t) => t === type);
		if (!name) {
			row.fail("the asset has no name.");
		}
		if (!assetType) {
			row.fail(`"${type}" isn't an asset type. Use ${ASSET_TYPES.join(", ")}.`);
		}
		const currency = row.currency(saved?.currency ?? base);
		const asset: Asset = {
			id: saved?.id ?? (row.id || context.newId()),
			name,
			type: assetType ?? "other",
			symbol: row.text("symbol", saved?.symbol),
			isin: row.text("isin", saved?.isin),
			exchange: row.text("exchange", saved?.exchange),
			currency,
			price: row.amount("price", "price", saved?.price),
			priceDate: row.date("price date", saved?.priceDate),
			rate: row.rate(currency, saved?.currency === currency ? saved.rate : 0),
			rateDate: row.date("rate date", saved?.rateDate),
			archived: /^(yes|true|1)$/i.test(row.text("archived", saved?.archived ? "yes" : "no")),
		};
		if (!row.ok()) {
			return;
		}
		assets.set(asset.id, asset);
		if (saved && isSame(saved, asset)) {
			plan.unchanged++;
			return;
		}
		plan.added.assets += saved ? 0 : 1;
		plan.assets.push(asset);
	}

	function findAsset(row: Reader, saved?: Transaction): Asset | null {
		const [name, symbol, isin] = [row.text("asset"), row.text("symbol"), row.text("isin")];
		let found = [...assets.values()];
		let matched = false;
		for (const matches of [
			(a: Asset) => !!name && same(a.name, name),
			(a: Asset) => !!symbol && same(a.symbol, symbol),
			(a: Asset) => !!isin && same(a.isin, isin),
		]) {
			const narrowed = found.filter(matches);
			if (narrowed.length) {
				found = narrowed;
				matched = true;
			}
			if (matched && found.length === 1) {
				return found[0];
			}
		}
		const current = matched && found.find((a) => a.id === saved?.assetId);
		if (current) {
			return current;
		}
		const label = name || symbol || isin;
		row.fail(
			!label
				? "the transaction has no asset."
				: matched
					? `more than one asset matches "${label}".`
					: `there's no asset "${label}". Import your assets too, or add it first.`,
		);
		return null;
	}

	function findAccount(row: Reader, saved?: Transaction): string {
		const name = row.text("account");
		const matches = accounts.filter((a) => same(a.name, name));
		const found = matches.find((a) => a.id === saved?.accountId) ?? matches[0];
		if (found) {
			return found.id;
		}
		if (!name) {
			if (saved && row.text("account", "-") === "-") {
				return saved.accountId;
			}
			row.fail("the transaction has no account.");
			return "";
		}
		const actual = context.actualAccounts.find(
			(a) => !a.closed && same(a.name, name) && !accounts.some((p) => p.actualAccountId === a.id),
		);
		const account: PortfolioAccount = {
			id: context.newId(),
			name,
			provider: "",
			reference: "",
			ownerId: null,
			actualAccountId: actual?.id ?? null,
			archived: false,
		};
		accounts.push(account);
		plan.accounts.push(account);
		return account.id;
	}

	function ownerId(name: string): string {
		if (same(name, UNASSIGNED)) {
			return "";
		}
		const found = owners.find((owner) => same(owner.name, name));
		if (found) {
			return found.id;
		}
		const owner = { id: context.newId(), name };
		owners.push(owner);
		plan.owners.push(owner);
		return owner.id;
	}

	function readOwners(row: Reader, quantity: number, saved?: Transaction): Allocation[] {
		const text = row.text("owners", "-");
		if (text === "-" && saved && saved.quantity === quantity) {
			return saved.allocations;
		}
		if (!text || text === "-" || same(text, UNASSIGNED)) {
			return [];
		}
		const parts = text.split("|").map((part) => /^(.+):\s*([\d.,e+-]+)$/i.exec(part.trim()));
		if (owners.some((owner) => same(owner.name, text)) || (parts.length === 1 && !parts[0])) {
			return [{ ownerId: ownerId(text), quantity }];
		}
		const allocations = new Map<string, number>();
		for (const part of parts) {
			const units = part && readNumber(part[2]);
			if (!part || !units) {
				row.fail(`can't read the owners "${text}". Write them like "Ann: 7.5 | Bob: 2.5".`);
				return [];
			}
			const id = ownerId(part[1].trim());
			allocations.set(id, (allocations.get(id) ?? 0) + units);
		}
		const total = [...allocations.values()].reduce((sum, units) => sum + units, 0);
		if (Math.abs(total - quantity) > 1e-8) {
			row.fail(`the owners have ${total} units together, not ${quantity}.`);
		}
		return [...allocations].map(([id, units]) => ({ ownerId: id, quantity: units }));
	}

	const savedTransactions = new Map(data.transactions.map((tx) => [tx.id, tx]));

	function readTransaction(row: Reader): void {
		const saved = savedTransactions.get(row.id);
		const side = row.text("type").toLowerCase();
		if (side !== "buy" && side !== "sell") {
			row.fail(`the type is "${side}", not buy or sell.`);
		}
		const date = row.date("date");
		if (!date && !row.text("date")) {
			row.fail("the transaction has no date.");
		}
		const quantity = row.amount("quantity", "quantity");
		if (row.ok() && !quantity) {
			row.fail("the quantity is zero.");
		}
		if (!saved && !row.text("price per unit")) {
			row.fail('the transaction has no "Price per unit".');
		}
		const asset = findAsset(row, saved);
		const currency = row.currency(saved?.currency ?? asset?.currency ?? base);
		const tx: Transaction = {
			id: row.id || context.newId(),
			accountId: findAccount(row, saved),
			assetId: asset?.id ?? "",
			side: side === "sell" ? "sell" : "buy",
			date,
			settlementDate: row.date("settlement date", saved?.settlementDate),
			quantity,
			unitPrice: row.amount("price per unit", "price", saved?.unitPrice),
			currency,
			rate: row.rate(currency, saved?.currency === currency ? saved.rate : 0),
			costs: {
				brokerage: row.amount("brokerage fee", "cost", saved?.costs.brokerage),
				tax: row.amount("stock-exchange tax", "cost", saved?.costs.tax),
				other: row.amount("other cost", "cost", saved?.costs.other),
				otherLabel: row.text("other cost label", saved?.costs.otherLabel),
			},
			allocations: readOwners(row, quantity, saved),
			reference: row.text("reference", saved?.reference),
			notes: row.text("notes", saved?.notes),
			// Rows traded on one day keep the order they have in the file.
			createdAt: saved?.createdAt ?? context.now + plan.transactions.length,
		};
		if (!row.ok()) {
			return;
		}
		// Importing a file without IDs a second time shouldn't record everything twice.
		const recorded = (other: Transaction) =>
			(["accountId", "assetId", "side", "date", "quantity", "unitPrice"] as const).every(
				(key) => other[key] === tx[key],
			);
		if (saved ? isSame(saved, tx) : !row.id && data.transactions.some(recorded)) {
			plan.unchanged++;
			return;
		}
		plan.added.transactions += saved ? 0 : 1;
		plan.transactions.push(tx);
		plan.source.set(tx.id, row.where);
	}

	// Assets first, since transactions name them.
	for (const kind of ["assets", "transactions"] as const) {
		for (const file of files.filter((f) => f.kind === kind)) {
			for (const { line, cells } of file.rows) {
				const row = reader(file, line, cells);
				if (kind === "assets") {
					readAsset(row);
				} else {
					readTransaction(row);
				}
			}
		}
	}
	return plan;
}

/** Whether two records hold the same, whatever order their fields are in. */
function isSame(a: unknown, b: unknown): boolean {
	if (!a || !b || typeof a !== "object" || typeof b !== "object") {
		return a === b;
	}
	const [left, right] = [a, b] as Record<string, unknown>[];
	const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
	return [...keys].every((key) => isSame(left[key], right[key]));
}
