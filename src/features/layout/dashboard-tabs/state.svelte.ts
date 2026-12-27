export interface DashboardPage {
	id: string;
	name: string;
}

export interface TabActions {
	select: (id: string) => void;
	add: () => Promise<void>;
	rename: (id: string, name: string) => Promise<void>;
	duplicate: (page: DashboardPage) => Promise<void>;
	move: (id: string, step: -1 | 1) => void;
	remove: (id: string) => Promise<void>;
}

export const tabs = $state({
	pages: [] as DashboardPage[],
	current: "",
	/** ABT's own order; Actual keeps dashboards in the order they were made. */
	order: [] as string[],
	/** Actual's dashboard is being arranged. */
	editing: false,
});

/** Pages in the saved order, with any not in it after, in Actual's order. */
export function ordered(): DashboardPage[] {
	const index = new Map(tabs.order.map((id, i) => [id, i]));
	const rank = (page: DashboardPage) => index.get(page.id) ?? Infinity;
	return [...tabs.pages].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)));
}
