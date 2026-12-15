import type { AssetType, PricePoint } from "./types";

/** Prices and exchange rates from Yahoo Finance, the source ABT's stock widget already uses. */
const HOST = "https://query2.finance.yahoo.com";

export interface SearchResult {
	symbol: string;
	name: string;
	exchange: string;
	type: AssetType;
}

export interface Series {
	currency: string;
	/** Oldest first. */
	points: PricePoint[];
	/** The latest traded price, which can be newer than the last point. */
	latest: PricePoint | null;
}

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw => (value && typeof value === "object" ? (value as Raw) : {});
const first = (value: unknown): Raw => record(Array.isArray(value) ? value[0] : null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const isPrice = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value) && value > 0;

const TYPES: Record<string, AssetType> = {
	ETF: "etf",
	EQUITY: "share",
	MUTUALFUND: "fund",
	CRYPTOCURRENCY: "crypto",
	BOND: "bond",
};
const NOT_HELD = new Set(["OPTION", "FUTURE", "CURRENCY", "INDEX"]);

/** Currencies Yahoo quotes in hundredths: London in pence, Tel Aviv in agorot, Johannesburg in cents. */
const MINOR: Record<string, string> = { GBp: "GBP", GBX: "GBP", ILA: "ILS", ZAc: "ZAR" };

export function parseSearch(payload: unknown): SearchResult[] {
	const quotes = record(payload).quotes;
	return (Array.isArray(quotes) ? quotes : []).flatMap((item): SearchResult[] => {
		const quote = record(item);
		const symbol = text(quote.symbol);
		const kind = text(quote.quoteType).toUpperCase();
		if (!symbol || NOT_HELD.has(kind)) {
			return [];
		}
		return [
			{
				symbol,
				name: text(quote.longname) || text(quote.shortname) || symbol,
				exchange: text(quote.exchDisp) || text(quote.exchange),
				type: TYPES[kind] ?? "other",
			},
		];
	});
}

/** A moment as the date it was at the exchange, which for exchange rates isn't always UTC's. */
function dateAt(seconds: number, timeZone: string): string {
	const date = new Date(seconds * 1000);
	try {
		return date.toLocaleDateString("en-CA", {
			timeZone: timeZone || "UTC",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		});
	} catch {
		return date.toISOString().slice(0, 10);
	}
}

export function parseChart(payload: unknown): Series | null {
	const result = first(record(record(payload).chart).result);
	const meta = record(result.meta);
	const quoted = text(meta.currency);
	if (!quoted) {
		return null;
	}
	const scale = quoted in MINOR ? 100 : 1;
	// Closes arrive as 32-bit floats, 114.81 as 114.80999756; seven digits is all they hold.
	const clean = (price: number) => Number((price / scale).toPrecision(7));
	const zone = text(meta.exchangeTimezoneName);
	const times = Array.isArray(result.timestamp) ? result.timestamp : [];
	// What it traded at, not the dividend-adjusted close, so it matches a broker's confirmation.
	const closes = first(record(result.indicators).quote).close;
	const points = times.flatMap((time, i): PricePoint[] => {
		const price: unknown = Array.isArray(closes) ? closes[i] : null;
		return typeof time === "number" && isPrice(price)
			? [{ date: dateAt(time, zone), price: clean(price) }]
			: [];
	});
	const now = meta.regularMarketPrice;
	const at = meta.regularMarketTime;
	return {
		currency: MINOR[quoted] ?? quoted.toUpperCase(),
		points,
		latest:
			isPrice(now) && typeof at === "number"
				? { date: dateAt(at, zone), price: clean(now) }
				: (points.at(-1) ?? null),
	};
}

export function priceOnOrBefore(points: PricePoint[], date: string): PricePoint | null {
	return points.filter((point) => point.date <= date).at(-1) ?? null;
}

async function get(path: string, params: Record<string, string>): Promise<unknown> {
	const reply = await browser.runtime.sendMessage({
		type: "fetch",
		url: `${HOST}${path}?${new URLSearchParams(params)}`,
		responseType: "json",
	});
	if (!reply?.ok) {
		throw new Error(`Yahoo Finance replied ${reply?.status ?? "nothing"}`);
	}
	return reply.data;
}

async function chart(symbol: string, params: Record<string, string>): Promise<Series> {
	const series = parseChart(await get(`/v8/finance/chart/${encodeURIComponent(symbol)}`, params));
	if (!series) {
		throw new Error(`No prices for ${symbol}`);
	}
	return series;
}

/** Finds assets by name, ticker or ISIN. */
export async function searchAssets(query: string): Promise<SearchResult[]> {
	return parseSearch(
		await get("/v1/finance/search", { q: query, quotesCount: "8", newsCount: "0" }),
	);
}

export async function latestPrice(
	symbol: string,
): Promise<{ currency: string; price: number; date: string }> {
	const { currency, latest } = await chart(symbol, { interval: "1d", range: "5d" });
	if (!latest) {
		throw new Error(`No price for ${symbol}`);
	}
	return { currency, ...latest };
}

/** The close on `date`, or the last one before it for a weekend or holiday. */
export async function priceOn(
	symbol: string,
	date: string,
): Promise<{ currency: string; point: PricePoint | null }> {
	const day = Date.parse(`${date}T00:00:00Z`) / 1000;
	const { currency, points } = await chart(symbol, {
		interval: "1d",
		period1: String(day - 10 * 86_400),
		period2: String(day + 2 * 86_400),
	});
	return { currency, point: priceOnOrBefore(points, date) };
}

/** Units of `to` per unit of `from`, on a past date or now. */
export async function exchangeRate(from: string, to: string, date?: string): Promise<PricePoint> {
	const symbol = `${from}${to}=X`;
	const found = date ? (await priceOn(symbol, date)).point : await latestPrice(symbol);
	if (!found) {
		throw new Error(`No ${from} to ${to} rate`);
	}
	return { date: found.date, price: found.price };
}

export async function priceHistory(symbol: string): Promise<Series> {
	const series = await chart(symbol, { interval: "1wk", range: "5y" });
	const last = series.points.at(-1);
	if (series.latest && last && series.latest.date > last.date) {
		return { ...series, points: [...series.points, series.latest] };
	}
	return series;
}

const histories = new Map<string, Promise<Series>>();

/** Every day's close from just before `from` until now, remembered until the page reloads. */
export function dailyHistory(symbol: string, from: string): Promise<Series> {
	const key = `${symbol} ${from} ${new Date().toDateString()}`;
	const found =
		histories.get(key) ??
		chart(symbol, {
			interval: "1d",
			period1: String(Date.parse(`${from}T00:00:00Z`) / 1000 - 10 * 86_400),
			period2: String(Math.floor(Date.now() / 1000)),
		});
	histories.set(key, found);
	found.catch(() => histories.delete(key));
	return found;
}
