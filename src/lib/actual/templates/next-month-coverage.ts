import { send } from "@lib/actual/actual-api";
import { monthToSheet } from "@lib/format/months";
import { loadTemplatesByCategoryId } from "./actual-data";
import { isRemainderTemplate, type TemplateEntry } from "./templates";
import { createLogger } from "@lib/logger";

const log = createLogger("template-plan");

const CONCURRENCY = 8;

/**
 * What templates still need this month (`remaining`), how much of it Apply would assign
 * (`onApply`, per category in `applied`: Apply skips categories that already have money
 * assigned, unlike Overwrite), and what they ask for in all (`target`), so funded templates can
 * be told from templates asking nothing.
 */
export async function previewMonthTemplates(
	month: string,
	categories: { id: string }[],
	/** Already loaded, for previewing several months at once. */
	templates?: Map<string, TemplateEntry[]>,
): Promise<{
	remaining: number;
	onApply: number;
	target: number;
	applied: { id: string; amount: number }[];
} | null> {
	try {
		const templatesByCategory = templates ?? (await loadTemplatesByCategoryId(true));
		let remaining = 0;
		let onApply = 0;
		const applied: { id: string; amount: number }[] = [];
		let target = 0;
		// Bound bridge traffic for budgets with many categories.
		for (let start = 0; start < categories.length; start += CONCURRENCY) {
			const amounts = await Promise.all(
				categories.slice(start, start + CONCURRENCY).map(async ({ id }) => {
					// Remainder rules distribute spare funds; they have no funding target.
					const templates = (templatesByCategory.get(id) ?? [])
						.filter((entry) => !isRemainderTemplate(entry))
						.map((entry) => entry.engineTemplate);
					if (templates.length === 0) {
						return { id, need: 0, assigned: 0, asked: 0 };
					}
					const [result, assignedCell] = await Promise.all([
						send("budget/dry-run-category-template", {
							month,
							categoryId: id,
							templates,
						}),
						send("get-cell", {
							sheetName: monthToSheet(month),
							name: `budget-${id}`,
						}),
					]);
					if (!result || !Number.isFinite(result.budgeted)) {
						throw new Error("Template preview did not return a funding amount");
					}
					// Empty cells are unassigned; failed reads must not look like zero.
					const value: unknown = assignedCell?.value;
					const assigned = value === "" ? 0 : value;
					if (typeof assigned !== "number" || !Number.isFinite(assigned)) {
						throw new Error("Could not read existing template funding");
					}
					// The preview is the final assignment, not an additional amount.
					// Clamp each category so excess cannot cover a different goal.
					return {
						id,
						need: Math.max(0, result.budgeted - assigned),
						assigned,
						asked: Math.max(0, result.budgeted),
					};
				}),
			);
			for (const { id, need, assigned, asked } of amounts) {
				remaining += need;
				target += asked;
				if (assigned === 0 && need > 0) {
					onApply += need;
					applied.push({ id, amount: need });
				}
			}
		}
		return { remaining, onApply, target, applied };
	} catch (error) {
		log.warn("next-month template preview failed", error);
		// Never present a partial target or silently fall back to applied goals.
		return null;
	}
}
