<script lang="ts">
	import Dialog from "@lib/components/Dialog.svelte";
	import { onOutsideClick, positionPopover } from "@lib/dom/popover";
	import { portal } from "@lib/dom/svelte";
	import { ChevronDown, Plus } from "@lucide/svelte";
	import { tick } from "svelte";
	import { type DashboardPage, type TabActions, ordered, tabs } from "./state.svelte";

	let { actions }: { actions: TabActions } = $props();

	type Menu =
		| { kind: "options"; page: DashboardPage; anchor: HTMLElement }
		| { kind: "more"; anchor: HTMLElement };

	let menu = $state<Menu | null>(null);
	/** The options menu's dashboard, kept after it closes so the closing menu still has one. */
	let target = $state<DashboardPage | null>(null);
	let menuEl = $state<HTMLElement>();
	let renaming = $state("");
	let draft = $state("");
	let deleting = $state<DashboardPage | null>(null);
	let busy = $state(false);

	let root: HTMLElement;
	let row: HTMLElement;
	let addButton: HTMLElement;
	let measure: HTMLElement;
	let width = $state(0);
	let gap = $state(0);
	let sizes = $state<number[]>([]);
	let moreWidth = $state(0);

	const list = $derived(ordered());
	const label = (page: DashboardPage) => page.name || "Untitled";

	function measureTabs() {
		sizes = [...measure.querySelectorAll<HTMLElement>("[data-tab]")].map((el) => el.offsetWidth);
		moreWidth = measure.querySelector<HTMLElement>("[data-more]")?.offsetWidth ?? 0;
	}

	// The row only grows to its tabs, so the room is what the host leaves after the title and +.
	// Measured here too: the component mounts before it's on the page, when every width reads 0.
	function measureRoom() {
		// Hidden while editing, when there's nothing to measure.
		if (!row.offsetParent) {
			return;
		}
		const style = getComputedStyle(row);
		gap = parseFloat(style.columnGap) || 0;
		const padding = parseFloat(style.paddingRight) || 0;
		width = root.clientWidth - row.offsetLeft - addButton.offsetWidth - padding;
		measureTabs();
	}

	$effect(() => {
		const observer = new ResizeObserver(measureRoom);
		observer.observe(root);
		return () => observer.disconnect();
	});

	$effect(() => {
		if (!tabs.editing) {
			void tick().then(measureRoom);
		}
	});

	$effect(() => {
		void list.map(label).join();
		void tick().then(measureTabs);
	});

	// The tabs that fit, in order, always with the open one; the rest go under More.
	const split = $derived.by(() => {
		if (!width || sizes.length !== list.length) {
			return { shown: list, hidden: [] as DashboardPage[] };
		}
		const active = list.findIndex((page) => page.id === tabs.current);

		const total = sizes.reduce((sum, w) => sum + w, 0) + gap * (list.length - 1);
		if (total <= width) {
			return { shown: list, hidden: [] as DashboardPage[] };
		}
		const room = width - moreWidth - gap;
		const fit: number[] = [];
		let used = 0;
		for (let i = 0; i < list.length; i++) {
			const add = sizes[i] + (fit.length ? gap : 0);
			if (used + add > room) {
				break;
			}
			used += add;
			fit.push(i);
		}
		if (active >= 0 && !fit.includes(active)) {
			while (fit.length && used + gap + sizes[active] > room) {
				const last = fit.pop()!;
				used -= sizes[last] + (fit.length ? gap : 0);
			}
			fit.push(active);
		}
		const keep = new Set(fit);
		return {
			shown: list.filter((_, i) => keep.has(i)),
			hidden: list.filter((_, i) => !keep.has(i)),
		};
	});

	$effect(() => {
		if (!menu || !menuEl) {
			return;
		}
		positionPopover(menuEl, menu.anchor);
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				menu = null;
			}
		};
		document.addEventListener("keydown", onKey);
		const stop = onOutsideClick([menuEl, menu.anchor], () => (menu = null));
		return () => {
			stop();
			document.removeEventListener("keydown", onKey);
		};
	});

	function openOptions(page: DashboardPage, anchor: HTMLElement) {
		const same = menu?.kind === "options" && menu.page.id === page.id;
		target = page;
		menu = same ? null : { kind: "options", page, anchor };
	}

	function run(action: () => unknown) {
		menu = null;
		void action();
	}

	function startRename(page: DashboardPage) {
		menu = null;
		draft = page.name;
		renaming = page.id;
	}

	function finishRename(save: boolean) {
		const id = renaming;
		if (!id) {
			return;
		}
		renaming = "";
		const page = tabs.pages.find((p) => p.id === id);
		const name = draft.trim();
		if (save && page && name && name !== page.name) {
			void actions.rename(id, name);
		}
	}

	async function confirmDelete() {
		if (!deleting) {
			return;
		}
		busy = true;
		try {
			await actions.remove(deleting.id);
		} finally {
			busy = false;
			deleting = null;
		}
	}

	function focus(node: HTMLInputElement) {
		node.focus();
		node.select();
	}
</script>

<div class="dashboard-tabs" bind:this={root}>
	<span class="title">Reports</span>
	<span class="divider" aria-hidden="true"></span>
	{#if tabs.editing}
		{@const page = tabs.pages.find((p) => p.id === tabs.current)}
		<div class="editing">
			<span class="editing-name">Editing {page ? label(page) : "dashboard"}</span>
			<span class="hint">Drag to rearrange</span>
		</div>
	{/if}
	<div class="tabs-area" class:hidden={tabs.editing}>
		<div class="row" role="tablist" aria-label="Dashboards" bind:this={row}>
			{#each split.shown as page (page.id)}
				{@const active = page.id === tabs.current}
				<div
					class="tab"
					class:active
					class:open={menu?.kind === "options" && menu.page.id === page.id}
				>
					{#if renaming === page.id}
						<input
							class="rename"
							aria-label="Dashboard name"
							bind:value={draft}
							size={Math.max(draft.length, 4)}
							use:focus
							onkeydown={(e) => {
								if (e.key === "Enter") {
									finishRename(true);
								} else if (e.key === "Escape") {
									finishRename(false);
								}
							}}
							onblur={() => finishRename(true)}
						/>
					{:else}
						<button
							type="button"
							class="tab-btn"
							role="tab"
							aria-selected={active}
							onclick={() => actions.select(page.id)}
							oncontextmenu={(e) => {
								e.preventDefault();
								openOptions(page, e.currentTarget.parentElement ?? e.currentTarget);
							}}
						>
							{label(page)}
						</button>
						{#if !active}
							<span class="slot" aria-hidden="true"></span>
						{:else}
							<button
								type="button"
								class="options"
								aria-label="Options for {label(page)}"
								aria-haspopup="menu"
								onclick={(e) => openOptions(page, e.currentTarget.parentElement ?? e.currentTarget)}
							>
								<ChevronDown size={14} />
							</button>
						{/if}
					{/if}
				</div>
			{/each}
			{#if split.hidden.length > 0}
				<button
					type="button"
					class="tab-btn more"
					aria-haspopup="menu"
					onclick={(e) => {
						const anchor = e.currentTarget;
						menu = menu?.kind === "more" ? null : { kind: "more", anchor };
					}}
				>
					More ({split.hidden.length})
					<ChevronDown size={14} />
				</button>
			{/if}
		</div>
		<button
			type="button"
			class="abt-btn abt-btn--icon abt-btn--ghost"
			bind:this={addButton}
			aria-label="Add new dashboard"
			title="Add new dashboard"
			onclick={() => void actions.add()}
		>
			<Plus size={16} />
		</button>
	</div>
	<div class="measure" aria-hidden="true" bind:this={measure}>
		{#each list as page (page.id)}
			<span class="tab" data-tab
				><span class="tab-btn">{label(page)}</span><span class="slot"></span></span
			>
		{/each}
		<span class="tab-btn" data-more>More (99) <ChevronDown size={14} /></span>
	</div>
</div>

{#if menu}
	<div class="tabs-menu abt-popover abt-menu" role="menu" use:portal bind:this={menuEl}>
		{#if menu.kind === "more"}
			{#each split.hidden as page (page.id)}
				<button
					type="button"
					class="abt-menu__item"
					role="menuitem"
					onclick={() => run(() => actions.select(page.id))}
				>
					{label(page)}
				</button>
			{/each}
		{:else if target}
			{@const page = target}
			{@const index = list.findIndex((p) => p.id === page.id)}
			<button
				type="button"
				class="abt-menu__item"
				role="menuitem"
				onclick={() => startRename(page)}
			>
				Rename
			</button>
			<button
				type="button"
				class="abt-menu__item"
				role="menuitem"
				onclick={() => run(() => actions.duplicate(page))}
			>
				Duplicate
			</button>
			<button
				type="button"
				class="abt-menu__item"
				role="menuitem"
				disabled={index <= 0}
				onclick={() => run(() => actions.move(page.id, -1))}
			>
				Move left
			</button>
			<button
				type="button"
				class="abt-menu__item"
				role="menuitem"
				disabled={index >= list.length - 1}
				onclick={() => run(() => actions.move(page.id, 1))}
			>
				Move right
			</button>
			<div class="abt-menu__sep"></div>
			<button
				type="button"
				class="abt-menu__item danger"
				role="menuitem"
				disabled={list.length <= 1}
				onclick={() => {
					menu = null;
					deleting = page;
				}}
			>
				Delete dashboard
			</button>
		{/if}
	</div>
{/if}

{#if deleting}
	<Dialog
		title="Delete {label(deleting)}?"
		label="Delete dashboard"
		alert
		{busy}
		onClose={() => (deleting = null)}
	>
		<div class="abt-dialog__body">
			<p>Its widgets are deleted with it. Actual's undo (Ctrl+Z) brings it back.</p>
		</div>
		{#snippet footer()}
			<button type="button" class="abt-btn" disabled={busy} onclick={() => (deleting = null)}>
				Cancel
			</button>
			<button
				type="button"
				class="abt-btn abt-tone-danger"
				disabled={busy}
				onclick={() => void confirmDelete()}
			>
				Delete dashboard
			</button>
		{/snippet}
	</Dialog>
{/if}

<style>
	.dashboard-tabs {
		position: relative;
		display: flex;
		align-items: stretch;
		flex: 1 1 auto;
		min-width: 0;
		margin-right: var(--abt-space-4);
		font-size: var(--abt-text-lg);
		font-weight: 500;
	}

	/* Stands in for Actual's "Reports:" label, at its size, which sync passes in. */
	.title {
		align-self: center;
		flex-shrink: 0;
		color: var(--abt-ink);
		font-size: var(--abt-dashboard-title-size);
		white-space: nowrap;
	}

	.divider {
		align-self: center;
		flex-shrink: 0;
		width: 1px;
		height: 1.5em;
		margin-inline: var(--abt-space-5);
		background: var(--abt-panel-border);
	}

	/* The gap leaves room for each tab's options button beside it. */
	.row {
		display: flex;
		align-items: stretch;
		gap: var(--abt-space-5);
		flex: 0 1 auto;
		min-width: 0;
		overflow: hidden;
	}

	/* The underline sits on the header's bottom border. */
	.tab {
		position: relative;
		display: flex;
		align-items: center;
		flex-shrink: 0;
		margin-bottom: -1px;
		border-bottom: 2px solid transparent;
	}

	.tab-btn {
		display: inline-flex;
		align-items: center;
		align-self: stretch;
		gap: var(--abt-space-2);
		appearance: none;
		padding: 0;
		border: 0;
		background: none;
		color: var(--abt-muted);
		font: inherit;
		white-space: nowrap;
		cursor: pointer;
		transition: color 0.12s;
	}

	.tab-btn:hover {
		color: var(--abt-ink);
	}

	.tab-btn:focus-visible,
	.options:focus-visible {
		outline: 2px solid var(--abt-accent-4);
		outline-offset: 2px;
	}

	.active {
		border-bottom-color: var(--abt-selected-fg);
	}

	.active .tab-btn {
		color: var(--abt-selected-fg);
	}

	.more {
		flex-shrink: 0;
		margin-bottom: 1px;
	}

	/* Every tab keeps a slot the open tab's chevron fills, so names sit evenly apart and switching
	   doesn't shift the row. */
	.options,
	.slot {
		flex-shrink: 0;
		width: 18px; /* raw: the chevron and its padding */
		height: 18px; /* raw: matches its width */
		margin-left: var(--abt-space-2);
	}

	.options {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0;
		border: 0;
		border-radius: var(--abt-radius-sm);
		background: none;
		color: var(--abt-selected-fg);
		cursor: pointer;
	}

	.options:hover,
	.open .options {
		background: var(--abt-selected-bg);
	}

	.rename {
		align-self: center;
		padding: var(--abt-space-1) var(--abt-space-2);
		border: 1px solid var(--abt-accent-4);
		border-radius: var(--abt-radius-sm);
		background: var(--abt-control-bg, var(--abt-fill));
		color: var(--abt-ink);
		font: inherit;
		outline: none;
	}

	.tabs-area {
		display: flex;
		align-items: stretch;
		flex: 1 1 auto;
		min-width: 0;
	}

	/* Hidden rather than removed while editing, so its measurements stay ready. */
	.tabs-area.hidden {
		display: none;
	}

	.editing {
		display: flex;
		align-items: center;
		gap: var(--abt-space-4);
		min-width: 0;
	}

	.editing-name {
		color: var(--abt-selected-fg);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.hint {
		flex-shrink: 0;
		padding: var(--abt-space-1) var(--abt-space-4);
		border-radius: var(--abt-radius-pill);
		background: var(--abt-selected-bg);
		color: var(--abt-selected-fg);
		font-size: var(--abt-text-md);
		font-weight: 500;
	}

	.tabs-area > :global(.abt-btn) {
		align-self: center;
		flex-shrink: 0;
	}

	.measure {
		position: absolute;
		top: 0;
		left: 0;
		display: flex;
		visibility: hidden;
		pointer-events: none;
	}

	.tabs-menu {
		position: fixed;
		z-index: 10000;
		min-width: 180px;
	}

	.danger {
		color: var(--color-errorText);
	}
</style>
