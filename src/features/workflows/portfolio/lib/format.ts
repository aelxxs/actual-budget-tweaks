import { fmtAmount, fmtNumber } from "@lib/format/currency";
import type { AssetType } from "./types";

export const TYPE_LABELS: Record<AssetType, string> = {
	etf: "ETF",
	share: "Share",
	fund: "Fund",
	bond: "Bond",
	crypto: "Crypto",
	other: "Other",
};

export const CURRENCIES = [
	"EUR",
	"USD",
	"GBP",
	"CHF",
	"CAD",
	"AUD",
	"JPY",
	"NOK",
	"SEK",
	"DKK",
	"PLN",
];

/** The usual currencies, with any others already in use. */
export const currencyChoices = (...used: string[]): string[] => [
	...new Set([...CURRENCIES, ...used.filter(Boolean)]),
];

export const fmtQuantity = (n: number): string => fmtNumber(n, { max: 8 });
export const fmtPrice = (n: number, currency: string): string =>
	fmtAmount(n, currency, { maxDigits: 4 });
export const fmtShare = (n: number): string => `${fmtNumber(n * 100, { min: 1, max: 1 })}%`;
export const fmtSignedShare = (n: number): string =>
	`${n > 0 ? "+" : n < 0 ? "-" : ""}${fmtShare(Math.abs(n))}`;
