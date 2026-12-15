import type {
	Allocation,
	Asset,
	AssetType,
	Owner,
	PortfolioAccount,
	PortfolioData,
	Profile,
	Transaction,
} from "./types";

/**
 * Each record is its own row in Actual's synced preferences, so edits to different records on two
 * devices merge. The prefix isn't settings' "abt:", which removing ABT from a budget empties.
 */
export const PREFIX = "abt-portfolio:";
export const CURRENCY_KEY = `${PREFIX}currency`;

export interface Records {
	owner: Owner;
	profile: Profile;
	account: PortfolioAccount;
	asset: Asset;
	tx: Transaction;
}
export type Kind = keyof Records;

export type Ordered = "owner" | "profile";
/** One row holds a whole order, so moving something is a single change to undo. */
export const orderKey = (kind: Ordered) => `${PREFIX}order:${kind}`;

export const recordKey = (kind: Kind, id: string) => `${PREFIX}${kind}:${id}`;

type Raw = Record<string, unknown>;
const ASSET_TYPES: AssetType[] = ["etf", "share", "fund", "bond", "crypto", "other"];

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => text(value) || null;
const amount = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

// Synced data can come from another version of ABT, so every field is checked. Null drops a record.
const parsers: { [K in Kind]: (id: string, raw: Raw) => Records[K] | null } = {
	owner: (id, raw) => ({ id, name: text(raw.name) }),
	profile: (id, raw) => ({
		id,
		name: text(raw.name),
		ownerIds: list(raw.ownerIds).filter((owner) => typeof owner === "string"),
	}),
	account: (id, raw) => ({
		id,
		name: text(raw.name),
		provider: text(raw.provider),
		reference: text(raw.reference),
		ownerId: textOrNull(raw.ownerId),
		actualAccountId: textOrNull(raw.actualAccountId),
		archived: raw.archived === true,
	}),
	asset: (id, raw) => ({
		id,
		name: text(raw.name),
		type: ASSET_TYPES.find((type) => type === raw.type) ?? "other",
		symbol: text(raw.symbol),
		isin: text(raw.isin),
		exchange: text(raw.exchange),
		currency: text(raw.currency),
		price: amount(raw.price),
		priceDate: text(raw.priceDate),
		rate: amount(raw.rate) || 1,
		rateDate: text(raw.rateDate),
		archived: raw.archived === true,
	}),
	tx: (id, raw) => {
		const costs = (raw.costs && typeof raw.costs === "object" ? raw.costs : {}) as Raw;
		const quantity = amount(raw.quantity);
		if (!quantity || !/^\d{4}-\d{2}-\d{2}$/.test(text(raw.date))) {
			return null;
		}
		return {
			id,
			accountId: text(raw.accountId),
			assetId: text(raw.assetId),
			side: raw.side === "sell" ? "sell" : "buy",
			date: text(raw.date),
			settlementDate: text(raw.settlementDate),
			quantity,
			unitPrice: amount(raw.unitPrice),
			currency: text(raw.currency),
			rate: amount(raw.rate) || 1,
			costs: {
				brokerage: amount(costs.brokerage),
				tax: amount(costs.tax),
				other: amount(costs.other),
				otherLabel: text(costs.otherLabel),
			},
			allocations: list(raw.allocations).flatMap((item): Allocation[] => {
				const entry = (item ?? {}) as Raw;
				const units = amount(entry.quantity);
				return units ? [{ ownerId: text(entry.ownerId), quantity: units }] : [];
			}),
			reference: text(raw.reference),
			notes: text(raw.notes),
			createdAt: amount(raw.createdAt),
		};
	},
};

function parseJson(value: string): unknown {
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
}

/** Reads the portfolio out of a budget's preferences, skipping emptied and malformed rows. */
export function readPortfolio(prefs: Record<string, string | null | undefined>): PortfolioData {
	const found: { [K in Kind]: Records[K][] } = {
		owner: [],
		profile: [],
		account: [],
		asset: [],
		tx: [],
	};
	const add = <K extends Kind>(kind: K, id: string, raw: Raw) => {
		const record = parsers[kind](id, raw);
		if (record) {
			found[kind].push(record);
		}
	};
	let currency: string | null = null;
	for (const [key, value] of Object.entries(prefs)) {
		if (!key.startsWith(PREFIX) || value == null) {
			continue;
		}
		const raw = parseJson(value);
		if (key === CURRENCY_KEY) {
			currency = textOrNull(raw);
			continue;
		}
		const [kind, id] = key.slice(PREFIX.length).split(":");
		if (id && Object.hasOwn(parsers, kind) && raw && typeof raw === "object") {
			add(kind as Kind, id, raw as Raw);
		}
	}
	const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
	// Anything added since the order was set comes last.
	const arrange = <T extends { id: string; name: string }>(kind: Ordered, items: T[]): T[] => {
		const ids = list(parseJson(prefs[orderKey(kind)] ?? ""));
		const place = ({ id }: T) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
		return items.sort((a, b) => place(a) - place(b) || byName(a, b));
	};
	return {
		currency,
		owners: arrange("owner", found.owner),
		profiles: arrange("profile", found.profile),
		accounts: found.account.sort(byName),
		assets: found.asset.sort(byName),
		transactions: found.tx,
	};
}
