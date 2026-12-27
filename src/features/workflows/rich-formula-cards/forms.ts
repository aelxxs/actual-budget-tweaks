import { loadCurrentBudgetId } from "@lib/actual/actual-api";
import { getValue, setValue } from "@lib/store";
import type { Model } from "./builder";

/** Each card's Builder form, kept with the formula it wrote, per budget. */
export const FORMS_KEY = "formula-builder";

type Forms = Record<string, { model: Model; formula: string }>;

async function formsKey(): Promise<string | null> {
	const budgetId = await loadCurrentBudgetId().catch(() => undefined);
	return budgetId ? `${FORMS_KEY}:${budgetId}` : null;
}

/** The form that wrote `formula`; null once the formula was changed some other way. */
export async function loadForm(widgetId: string, formula: string): Promise<Model | null> {
	const key = await formsKey();
	if (!key) {
		return null;
	}
	const saved = (await getValue<Forms>(key, {}))[widgetId];
	return saved && saved.formula.trim() === formula.trim() ? saved.model : null;
}

export async function saveForm(widgetId: string, model: Model, formula: string): Promise<void> {
	const key = await formsKey();
	if (!key) {
		return;
	}
	const forms = await getValue<Forms>(key, {});
	await setValue(key, { ...forms, [widgetId]: { model, formula } });
}
