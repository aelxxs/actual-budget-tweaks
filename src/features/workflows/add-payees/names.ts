/*
 * Which typed payee names are new. No imports and no DOM, so the unit test can load it as it is.
 */

/** One name per line, trimmed; blank lines and names already listed or typed twice are skipped. */
export function newPayeeNames(
	text: string,
	existing: readonly string[],
): { add: string[]; skipped: number } {
	const seen = new Set(existing.map((name) => name.trim().toLowerCase()));
	const add: string[] = [];
	let skipped = 0;
	for (const line of text.split("\n")) {
		const name = line.trim();
		if (!name) {
			continue;
		}
		const key = name.toLowerCase();
		if (seen.has(key)) {
			skipped++;
			continue;
		}
		seen.add(key);
		add.push(name);
	}
	return { add, skipped };
}
