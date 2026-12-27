<script lang="ts">
	import {
		type Indicator,
		type RichCard,
		type Tone,
		cardTone,
		meterTone,
		noteParts,
		isAmount,
	} from "./parse";
	import Badge from "./Badge.svelte";
	import GlyphIcon from "@lib/components/GlyphIcon.svelte";
	import { GLYPH_PREFIX, glyphNamed } from "@lib/glyph-icons";

	/**
	 * `showBadge` is for a card without Actual's title row, which otherwise holds the badge.
	 * `title` draws that row inside the card, for the formula page's preview.
	 */
	const {
		card,
		showBadge,
		title = null,
	}: { card: RichCard; showBadge: boolean; title?: string | null } = $props();

	const glyph = $derived(card.icon ? glyphNamed(`${GLYPH_PREFIX}${card.icon}`) : undefined);

	const tone = $derived(cardTone(card));

	const percent = (n: number) => `${Math.round(n * 1000) / 10}`;
	const pos = (n: number) => `${n * 100}%`;

	type Meter = Extract<Indicator, { kind: "meter" }>;
	function bands(m: Meter): { from: number; to: number; tone: Tone }[] {
		const edges = [0, ...m.thresholds, 1];
		return edges
			.slice(1)
			.map((to, i) => ({ from: edges[i], to, tone: meterTone({ ...m, fraction: edges[i] }) }));
	}
</script>

<div class="rich">
	{#if title !== null}
		<div class="head">
			{#if glyph}<GlyphIcon {glyph} size={16} />{/if}
			<span class="name">{title}</span>
			{#if card.badge}
				<Badge text={card.badge.text} tone={card.badge.tone ?? tone ?? "neutral"} />
			{/if}
		</div>
	{/if}
	<div class="content">
		{#if title === null && showBadge && card.badge}
			<Badge text={card.badge.text} tone={card.badge.tone ?? tone ?? "neutral"} />
		{/if}
		{#if card.value}
			<div class="value" data-tone={tone}>
				<span class="abt-privacy-number">{card.value.text}</span>
				{#if card.value.suffix}<span class="suffix">{card.value.suffix}</span>{/if}
			</div>
		{/if}
		{#if card.notes.length}
			<div class="notes">
				{#each card.notes as note, i (i)}
					<div class="note">
						{#each noteParts(note) as part, j (j)}
							<span class:strong={part.strong} class:abt-privacy-number={part.amount}
								>{part.text}</span
							>
						{/each}
					</div>
				{/each}
			</div>
		{/if}

		{#if card.indicators.length}
			<div class="indicators">
				{#each card.indicators as item, i (i)}
					{#if item.kind === "bar"}
						<div class="scale">
							<div class="track">
								<div class="fill" data-tone={item.tone} style:width={pos(item.fraction)}></div>
								{#each item.labels.filter((l) => l.at !== null) as label, j (j)}
									<span class="tick" style:left={pos(label.at ?? 0)}></span>
								{/each}
							</div>
							<div class="labels">
								{#each item.labels as label, j (j)}
									{@const end =
										label.at === null &&
										j === item.labels.length - 1 &&
										(j > 0 || item.labels.length === 1)}
									<span
										class="label"
										class:start={label.at === null && !end}
										class:end
										style:left={label.at === null ? null : pos(label.at)}
										><span class:abt-privacy-number={isAmount(label.text)}>{label.text}</span></span
									>
								{/each}
							</div>
						</div>
					{:else if item.kind === "meter"}
						<div class="scale">
							<div class="track meter">
								{#each bands(item) as band, j (j)}
									<span
										class="band"
										data-tone={band.tone}
										style:left={pos(band.from)}
										style:width={pos(band.to - band.from)}
									></span>
								{/each}
								<span class="marker" style:left={pos(item.fraction)}></span>
							</div>
							<div class="labels">
								<span class="label start">0</span>
								{#each item.thresholds as t, j (j)}
									<span class="label" style:left={pos(t)}>{percent(t)}</span>
								{/each}
								<span class="label end">100%</span>
							</div>
						</div>
					{:else if item.kind === "dots"}
						<div class="dots" data-tone={item.tone}>
							{#each Array.from({ length: item.total }, (_, j) => j < item.filled) as on, j (j)}
								<span class="dot" class:on></span>
							{/each}
						</div>
					{:else}
						{@const total = item.parts.reduce((sum, p) => sum + p.value, 0) || 1}
						<div class="split">
							<div class="track parts">
								{#each item.parts as part, j (j)}
									<span
										class="part"
										style:flex-grow={part.value / total}
										style:background="var(--color-chartQual{(j % 9) + 1})"
									></span>
								{/each}
							</div>
							<div class="legend">
								{#each item.parts as part, j (j)}
									<span class="key">
										<span class="swatch" style:background="var(--color-chartQual{(j % 9) + 1})"
										></span>
										<span class="key-label">{part.label}</span>
										<strong class="abt-privacy-number">{part.amount}</strong>
									</span>
								{/each}
							</div>
						</div>
					{/if}
				{/each}
			</div>
		{/if}
	</div>
</div>

<style>
	.rich {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-width: 0;
		padding: 0 20px 12px; /* raw: lines up with Actual's card title */
		text-align: left;
		color: var(--abt-ink);
		font-variant-numeric: tabular-nums;
		line-height: 1.25;
	}
	.content {
		display: flex;
		flex: 1;
		align-items: stretch;
		flex-direction: column;
		justify-content: center;
		gap: var(--abt-space-3);
		min-height: 0;
	}
	/* Actual's card title, which the formula page's preview doesn't draw. */
	.head {
		display: flex;
		align-items: center;
		gap: var(--abt-space-3);
		padding-top: var(--abt-space-3);
		margin-bottom: var(--abt-space-5);
		font-size: var(--abt-text-lg);
		font-weight: 600;
	}
	.name {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.value {
		display: flex;
		align-items: baseline;
		gap: var(--abt-space-3);
		min-width: 0;
		/* Actual's own colour formula still sets the colour when the value names no tone. */
		color: var(--tone, var(--abt-formula-color, var(--abt-ink)));
		white-space: nowrap;
	}
	.value > :first-child {
		overflow: hidden;
		font-size: clamp(24px, min(12cqi, 30cqb), 52px); /* raw: a display value scales with the card */
		font-weight: 600;
		letter-spacing: -0.01em;
		line-height: 1.05;
		text-overflow: ellipsis;
	}
	.suffix {
		color: var(--abt-muted);
		font-size: clamp(var(--abt-text-lg), 4.5cqi, 18px); /* raw: sits beside the display value */
	}

	/*
	 * Notes that don't fit the card's height wrap into a second column, which is clipped, so a
	 * short card drops whole notes from the end instead of cutting one through its text.
	 */
	.notes {
		display: flex;
		flex: 0 1 auto;
		flex-flow: column wrap;
		gap: 0 var(--abt-space-6);
		min-height: 0;
		overflow: hidden;
	}
	.note {
		flex: none;
		width: 100%;
		overflow: hidden;
		color: var(--abt-muted);
		font-size: var(--abt-text-lg);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.note .strong {
		color: var(--abt-ink);
		font-weight: 600;
	}

	.indicators {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-4);
		margin-top: var(--abt-space-4);
	}

	.track {
		position: relative;
		height: 6px; /* raw: a bar */
		border-radius: var(--abt-radius-pill);
		background: var(--abt-ink-2);
	}
	.fill {
		height: 100%;
		border-radius: inherit;
		background: var(--tone, var(--abt-data));
	}
	.tick {
		position: absolute;
		top: -3px; /* raw: a tick over the bar */
		bottom: -3px; /* raw: a tick over the bar */
		width: 2px; /* raw: a tick */
		margin-left: -1px;
		border-radius: 1px;
		background: var(--abt-ink-5);
	}

	.meter {
		background: none;
	}
	.band {
		position: absolute;
		top: 0;
		bottom: 0;
		background: var(--tone-bg);
	}
	.band:first-child {
		border-radius: var(--abt-radius-pill) 0 0 var(--abt-radius-pill);
	}
	.band:nth-last-child(2) {
		border-radius: 0 var(--abt-radius-pill) var(--abt-radius-pill) 0;
	}
	.marker {
		position: absolute;
		top: -6px; /* raw: the marker stands over the bar */
		bottom: -6px; /* raw: the marker stands over the bar */
		width: 4px; /* raw: a marker */
		margin-left: -2px;
		border-radius: 2px;
		background: var(--abt-ink);
	}

	.labels {
		position: relative;
		height: 1.25em;
		margin-top: var(--abt-space-3);
		color: var(--abt-muted);
		font-size: var(--abt-text-md);
	}
	.label {
		position: absolute;
		top: 0;
		transform: translateX(-50%);
		white-space: nowrap;
	}
	.label.start {
		left: 0;
		transform: none;
	}
	.label.end {
		right: 0;
		left: auto;
		transform: none;
	}

	.dots {
		display: flex;
		gap: var(--abt-space-2);
	}
	.dot {
		flex: 1;
		max-width: 22px; /* raw: a dot stays a dot on a wide card */
		height: 8px; /* raw: a dot */
		border-radius: var(--abt-radius-pill);
		background: var(--abt-ink-2);
	}
	.dot.on {
		background: var(--tone, var(--abt-data));
	}

	.parts {
		display: flex;
		gap: 2px; /* raw: a seam between parts */
		overflow: hidden;
		background: none;
	}
	.part {
		flex-basis: 0;
		min-width: 3px; /* raw: a small part stays visible */
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: var(--abt-space-1) var(--abt-space-4);
		margin-top: var(--abt-space-3);
		color: var(--abt-muted);
		font-size: var(--abt-text-md);
	}
	.key {
		display: flex;
		align-items: center;
		gap: var(--abt-space-2);
		min-width: 0;
		white-space: nowrap;
	}
	/* Keys wrap first; a key wider than the card shortens its label and keeps the amount whole. */
	.key-label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.key strong {
		flex: none;
		color: var(--abt-ink);
		font-weight: 600;
	}
	.swatch {
		flex: none;
		width: 8px; /* raw: a swatch */
		height: 8px; /* raw: a swatch */
		border-radius: 2px;
	}
</style>
