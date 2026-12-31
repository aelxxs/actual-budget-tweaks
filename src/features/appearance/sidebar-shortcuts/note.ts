import { getValue, setValue, watchValue } from "@lib/store";

// Kept per budget, beside its shortcuts.
const STORAGE_KEY = "abt-shortcut-note";
const keyFor = (budgetId: string) => `${STORAGE_KEY}:${budgetId}`;

export async function loadNote(budgetId: string): Promise<string> {
	return (await getValue<string>(keyFor(budgetId), "")) ?? "";
}

export function saveNote(budgetId: string, text: string): Promise<void> {
	return setValue(keyFor(budgetId), text) as Promise<void>;
}

export function watchNote(budgetId: string, callback: (text: string) => void): () => void {
	return watchValue<string>(keyFor(budgetId), (text) => callback(text ?? ""));
}
