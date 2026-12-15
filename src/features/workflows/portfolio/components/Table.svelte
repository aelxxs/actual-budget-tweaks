<script lang="ts" module>
	export interface Column<K extends string> {
		key: K;
		label: string;
		num?: boolean;
		/** Text columns start A to Z, numbers largest first. */
		sortable?: boolean;
	}
	export interface Sort<K extends string> {
		key: K;
		down: boolean;
	}
</script>

<script lang="ts" generics="K extends string">
	import { ArrowDown, ArrowUp } from "@lucide/svelte";
	import type { Snippet } from "svelte";

	let {
		columns,
		sort = $bindable(),
		label,
		actions = false,
		children,
		footer,
	}: {
		columns: Column<K>[];
		sort?: Sort<K>;
		label: string;
		/** Leaves room for a last column of row buttons. */
		actions?: boolean;
		children: Snippet;
		/** A row of totals. */
		footer?: Snippet;
	} = $props();

	function sortBy(column: Column<K>) {
		sort =
			sort?.key === column.key
				? { key: column.key, down: !sort.down }
				: { key: column.key, down: !!column.num };
	}
</script>

<div class="wrap">
	<table aria-label={label}>
		<thead>
			<tr>
				{#each columns as column (column.key)}
					<th
						class:num={column.num}
						aria-sort={sort?.key === column.key
							? sort.down
								? "descending"
								: "ascending"
							: undefined}
					>
						{#if column.sortable}
							<button type="button" class="abt-label" onclick={() => sortBy(column)}>
								{column.label}
								{#if sort?.key === column.key}
									{#if sort.down}<ArrowDown size={11} />{:else}<ArrowUp size={11} />{/if}
								{/if}
							</button>
						{:else}
							<span class="abt-label">{column.label}</span>
						{/if}
					</th>
				{/each}
				{#if actions}<th class="actions"><span class="sr">Actions</span></th>{/if}
			</tr>
		</thead>
		<tbody>{@render children()}</tbody>
		{#if footer}<tfoot>{@render footer()}</tfoot>{/if}
	</table>
</div>

<style>
	.wrap {
		overflow-x: auto;
		border: 1px solid var(--abt-panel-border);
		border-radius: var(--abt-radius);
		background: var(--abt-panel-surface);
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: var(--abt-text-md);
	}
	th {
		padding: var(--abt-space-3) var(--abt-space-4);
		text-align: left;
		font-weight: inherit;
	}
	th button {
		display: inline-flex;
		align-items: center;
		gap: var(--abt-space-2);
		padding: 0;
		border: 0;
		background: none;
		font-family: inherit;
		cursor: pointer;
	}
	th button:hover {
		color: var(--abt-ink);
	}
	/* Rows come from each table's own component. */
	table :global(td) {
		padding: var(--abt-space-3) var(--abt-space-4);
		border-top: 1px solid var(--abt-line);
		vertical-align: middle;
	}
	table :global(tbody tr:hover) {
		background: var(--abt-ink-1);
	}
	table :global(tbody tr.opens) {
		cursor: pointer;
	}
	table :global(tfoot td) {
		border-top: 2px solid var(--abt-line);
		font-weight: 600;
	}
	table :global(.num) {
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	table :global(.sub) {
		display: block;
		font-size: var(--abt-text-sm);
		color: var(--abt-muted);
	}
	table :global(.good) {
		color: var(--color-budgetNumberPositive);
	}
	table :global(.bad) {
		color: var(--color-budgetNumberNegative);
	}
	table :global(.problem) {
		color: var(--color-errorText);
	}
	table :global(.actions) {
		width: 1%;
		text-align: right;
		white-space: nowrap;
	}
	table :global(.name) {
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 500;
		text-align: left;
		cursor: pointer;
	}
	table :global(.name:hover) {
		text-decoration: underline;
	}
	.sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
</style>
