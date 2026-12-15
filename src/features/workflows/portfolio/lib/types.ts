export type AssetType = "etf" | "share" | "fund" | "bond" | "crypto" | "other";
export type Side = "buy" | "sell";

export interface Owner {
	id: string;
	name: string;
}

/** A saved group of owners to view the portfolio by. */
export interface Profile {
	id: string;
	name: string;
	ownerIds: string[];
}

export interface PortfolioAccount {
	id: string;
	name: string;
	provider: string;
	reference: string;
	/** Who new transactions in it are assigned to. */
	ownerId: string | null;
	/** The account in Actual it's compared with; nothing is ever written to that account. */
	actualAccountId: string | null;
	archived: boolean;
}

export interface Asset {
	id: string;
	name: string;
	type: AssetType;
	/** Yahoo Finance's symbol, e.g. "VWCE.DE"; empty for an asset priced by hand. */
	symbol: string;
	isin: string;
	exchange: string;
	currency: string;
	/** In the asset's currency. */
	price: number;
	priceDate: string;
	/** Portfolio currency per unit of the asset's currency. */
	rate: number;
	rateDate: string;
	archived: boolean;
}

export interface Allocation {
	ownerId: string;
	quantity: number;
}

export interface Costs {
	brokerage: number;
	tax: number;
	other: number;
	otherLabel: string;
}

export interface Transaction {
	id: string;
	accountId: string;
	assetId: string;
	side: Side;
	/** YYYY-MM-DD */
	date: string;
	settlementDate: string;
	quantity: number;
	unitPrice: number;
	currency: string;
	/** Portfolio currency per unit of `currency`, on the trade date. */
	rate: number;
	costs: Costs;
	/** Empty when the portfolio had no owners, which counts as all unassigned. */
	allocations: Allocation[];
	reference: string;
	notes: string;
	/** Milliseconds; orders trades made on the same day. */
	createdAt: number;
}

export interface PortfolioData {
	/** The currency totals are in; null until the first record fixes it. */
	currency: string | null;
	owners: Owner[];
	profiles: Profile[];
	accounts: PortfolioAccount[];
	assets: Asset[];
	transactions: Transaction[];
}

/** What one owner holds of one asset in one account. */
export interface Position {
	accountId: string;
	assetId: string;
	ownerId: string;
	quantity: number;
	/** What the units still held cost, oldest sold first, in the portfolio currency. */
	cost: number;
}

/** What one owner made on the units a sale sold, in the portfolio currency. */
export interface Sale {
	transactionId: string;
	assetId: string;
	ownerId: string;
	/** Received, after the sale's own costs. */
	proceeds: number;
	/** What those units cost, with the costs of buying them, oldest first. */
	cost: number;
}

export interface Holding {
	assetId: string;
	quantity: number;
	cost: number;
	value: number;
	positions: Position[];
}

export interface PricePoint {
	date: string;
	price: number;
}
