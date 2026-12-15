<script lang="ts">
	import { isOverlayOpen, leaveOverlay } from "@features/core/overlay-page";
	import { graphView, openGraphView } from "@features/workflows/graph-view";
	import { openPortfolio, portfolioPage } from "@features/workflows/portfolio";
	import { openCalendar, spendingCalendar } from "@features/workflows/spending-calendar";
	import { navigate } from "@lib/actual/actual-api";
	import { Page, matchesPage, pagePath } from "@lib/actual/pages";
	import { getValue, setValue } from "@lib/store";
	import { storedValue } from "@lib/stored.svelte";
	import { CalendarDays, ChevronDown, Network, TrendingUp } from "@lucide/svelte";
	import { mainItems, trackSidebarMenu } from "../lib/menu.svelte";
	import { isTweaksOpen, settingsItem, settingsMenu, tweaksItem } from "../lib/nav";
	import { route, trackRoute } from "../lib/route.svelte";

	const calendarFeature = storedValue<boolean>(() => spendingCalendar.context);
	const graphFeature = storedValue<boolean>(() => graphView.context);
	const calendarFeatureEnabled = $derived(calendarFeature.current);
	const graphFeatureEnabled = $derived(graphFeature.current);
	const portfolioFeature = storedValue<boolean>(() => portfolioPage.context);

	// The spending calendar isn't a real Actual route — it's a DOM overlay this
	// extension itself manages (see spending-calendar/index.ts) — so opening it
	// goes through its own exported trigger rather than navigate()/__navigate.
	function openSpendingCalendar() {
		openCalendar();
	}

	// A navigation through the bridge happens in the main world, out of the overlay's sight, so
	// this nav leaves an open ABT page itself; it closes once Actual has drawn the new page.
	function go(page: Page) {
		const covered = isOverlayOpen();
		leaveOverlay(pagePath(page));
		// The page under the calendar is already showing; navigating again makes Actual remount it.
		if (covered && matchesPage(page)) {
			return;
		}
		navigate(pagePath(page));
	}

	const MORE_KEY = "experimental-sidebar-more-expanded";
	let moreExpanded = $state(false);

	$effect(() => {
		getValue<boolean>(MORE_KEY, false).then((stored) => (moreExpanded = stored));
	});

	function toggleMore() {
		moreExpanded = !moreExpanded;
		setValue(MORE_KEY, moreExpanded);
	}

	$effect(() => trackRoute());
	$effect(() => trackSidebarMenu());

	// `route()` is read in this expression so each binding calling it tracks navigation.
	function isActive(page: Page): boolean {
		return Boolean(route()) && matchesPage(page);
	}

	const inSettings = $derived(settingsMenu().some((item) => isActive(item.page)));

	// Opens on arriving at a settings page, like Actual's own menu; collapsing it there sticks.
	$effect(() => {
		if (inSettings) {
			moreExpanded = true;
		}
	});
</script>

<nav class="nav">
	{#each mainItems() as item (item.page)}
		<button
			type="button"
			class="nav-link"
			class:active={isActive(item.page)}
			onclick={() => go(item.page)}
		>
			<span class="nav-icon"><item.icon strokeWidth={1.5} /></span>
			<span class="nav-label">{item.label}</span>
		</button>
	{/each}

	{#if calendarFeatureEnabled}
		<button
			type="button"
			class="nav-link"
			class:active={isActive(Page.Calendar)}
			onclick={openSpendingCalendar}
		>
			<span class="nav-icon"><CalendarDays strokeWidth={1.5} /></span>
			<span class="nav-label">Calendar</span>
		</button>
	{/if}

	{#if graphFeatureEnabled}
		<button
			type="button"
			class="nav-link"
			class:active={isActive(Page.Graph)}
			onclick={openGraphView}
		>
			<span class="nav-icon"><Network strokeWidth={1.5} /></span>
			<span class="nav-label">Graph</span>
		</button>
	{/if}

	{#if portfolioFeature.current}
		<button
			type="button"
			class="nav-link"
			class:active={isActive(Page.Portfolio)}
			onclick={openPortfolio}
		>
			<span class="nav-icon"><TrendingUp strokeWidth={1.5} /></span>
			<span class="nav-label">Portfolio</span>
		</button>
	{/if}

	<button
		type="button"
		class="nav-link"
		class:active={!moreExpanded && inSettings}
		aria-expanded={moreExpanded}
		onclick={toggleMore}
	>
		<span class="nav-icon"><settingsItem.icon strokeWidth={1.5} /></span>
		<span class="nav-label">{settingsItem.label}</span>
		<span class="nav-caret">
			<ChevronDown
				class={moreExpanded ? "caret" : "caret collapsed"}
				color="var(--abt-ink-5)"
				strokeWidth={3}
			/>
		</span>
	</button>

	{#if moreExpanded}
		<div class="nav-sublist">
			{#each settingsMenu() as sub (sub.page)}
				<button
					type="button"
					class="nav-link nav-sublink"
					class:active={isActive(sub.page) && !(sub.page === Page.Settings && isTweaksOpen())}
					onclick={() => go(sub.page)}
				>
					<span class="nav-icon"><sub.icon strokeWidth={1.5} /></span>
					<span class="nav-label">{sub.label}</span>
				</button>
			{/each}
			<button
				type="button"
				class="nav-link nav-sublink"
				class:active={Boolean(route()) && isTweaksOpen()}
				onclick={() => {
					leaveOverlay(tweaksItem.path);
					navigate(tweaksItem.path);
				}}
			>
				<span class="nav-icon"><tweaksItem.icon strokeWidth={1.5} /></span>
				<span class="nav-label">{tweaksItem.label}</span>
			</button>
		</div>
	{/if}
</nav>

<style>
	.nav {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-1);
	}
	.nav-link {
		display: flex;
		align-items: center;
		gap: var(--abt-space-3);
		width: 100%;
		padding: calc(var(--sb-row-pad-y, 5px) + 2px) 8px;
		border-radius: var(--abt-radius);
		text-align: left;
		transition: background 0.12s ease;
	}
	.nav-link:hover {
		background: var(--abt-ink-4);
	}
	.nav-link.active {
		background: var(--abt-accent-2);
	}
	.nav-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 18px;
		height: 18px;
		flex-shrink: 0;
		color: var(--abt-subtle);
	}
	.nav-icon :global(svg) {
		width: 17px;
		height: 17px;
	}
	.nav-label {
		font-size: var(--abt-text-lg);
		font-weight: 500;
		letter-spacing: 0.16px;
		color: var(--abt-ink);
	}
	.nav-link.active .nav-icon {
		color: var(--abt-accent);
	}
	.nav-link.active .nav-label {
		color: var(--abt-accent);
	}

	/* Settings disclosure caret + sub-links */
	.nav-caret {
		margin-left: auto;
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--abt-ink-5);
	}
	.nav .nav-caret :global(.caret) {
		width: 14px;
		height: 14px;
	}
	.nav-sublist {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-1);
		margin: 2px 0 2px 17px;
		padding-left: 10px;
		border-left: 1px solid var(--abt-ink-3);
	}
	/* A step down from the top-level links, so they read as children of Settings. */
	.nav-sublink {
		gap: 10px;
		padding: var(--sb-row-pad-y, 5px) var(--abt-space-3);
	}
	.nav-sublink .nav-icon {
		width: 15px;
		height: 15px;
	}
	.nav-sublink .nav-icon :global(svg) {
		width: 14px;
		height: 14px;
	}
	.nav-sublink .nav-label {
		font-size: var(--abt-text-md);
	}
</style>
