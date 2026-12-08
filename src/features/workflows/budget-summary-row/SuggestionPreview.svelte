<script lang="ts" module>
	export interface PreviewRow {
		id: string;
		/** What the action puts in this category; 0 when To Budget runs out first. */
		amount: number;
		/** What it needs in full, when that's more than it gets. */
		of?: number;
	}

	export interface Preview {
		title: string;
		/** The action's name, for the confirm button and the dialog's label. */
		verb: string;
		/** Around the total: "Moves" $X "from To Budget into …". */
		lead: string;
		intro: string;
		/** Left null while the amounts load. */
		rows: PreviewRow[] | null;
		total: number;
		/** For a category To Budget doesn't reach. */
		skipped: string;
		note?: string;
		run: () => void;
	}
</script>

<script lang="ts">
	import Dialog from "@lib/components/Dialog.svelte";
	import CategoryIcon from "@lib/components/CategoryIcon.svelte";
	import { fmtMoney } from "@lib/format/currency";

	const {
		preview,
		names,
		onClose,
	}: { preview: Preview; names: Map<string, string>; onClose: () => void } = $props();

	const ready = $derived(!!preview.rows?.length);
</script>

<Dialog title={preview.title} label={preview.verb} alert {onClose}>
	<div class="abt-dialog__body abt-stack abt-gap-4">
		{#if !preview.rows}
			<p class="sp__text sp__hint">Working out the amounts…</p>
		{:else if !preview.rows.length}
			<p class="sp__text">Nothing to change right now.</p>
		{:else}
			<p class="sp__text">
				{preview.lead} <span class="abt-privacy-number">{fmtMoney(preview.total)}</span>
				{preview.intro}
			</p>
			<ul class="sp__list">
				{#each preview.rows as row (row.id)}
					<li class="sp__row" class:is-skipped={row.amount <= 0}>
						<CategoryIcon id={row.id} size={14} />
						<span class="sp__name">{names.get(row.id) ?? "Category"}</span>
						<span class="sp__amount abt-num abt-privacy-number">
							{#if row.amount <= 0}
								{preview.skipped}
							{:else if row.of != null && row.amount < row.of}
								{fmtMoney(row.amount)} of {fmtMoney(row.of)}
							{:else}
								{fmtMoney(row.amount)}
							{/if}
						</span>
					</li>
				{/each}
			</ul>
			{#if preview.note}
				<p class="sp__text sp__hint">{preview.note}</p>
			{/if}
		{/if}
	</div>
	{#snippet footer()}
		<button type="button" class="abt-btn" onclick={onClose}>Cancel</button>
		<button type="button" class="abt-btn abt-tone-accent" disabled={!ready} onclick={preview.run}>
			{preview.verb}
			{#if ready}<span class="abt-privacy-number">{fmtMoney(preview.total)}</span>{/if}
		</button>
	{/snippet}
</Dialog>

<style>
	.sp__text {
		margin: 0;
	}
	.sp__hint {
		color: var(--abt-muted);
		font-size: var(--abt-text-sm);
	}
	.sp__list {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-2);
		max-height: 240px; /* raw: a scrolling list past about eight rows */
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	.sp__row {
		display: flex;
		align-items: center;
		gap: var(--abt-space-3);
	}
	.sp__row.is-skipped {
		color: var(--abt-muted);
	}
	.sp__name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sp__amount {
		flex: none;
	}
</style>
