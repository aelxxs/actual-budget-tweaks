<script lang="ts">
	import { GLYPHS, type Glyph } from "@lib/glyphs";
	import GlyphIcon from "@lib/components/GlyphIcon.svelte";
	import { Plus, X } from "@lucide/svelte";
	import {
		type Format,
		type Model,
		type Part,
		type Slot,
		type Tone,
		NAME,
		emptyPart,
		emptySlot,
		meterBadge,
	} from "./builder";
	import ExprField from "./ExprField.svelte";

	/** `model` is the form's state, which the caller writes out as it changes. */
	const { model, queries }: { model: Model; queries: string[] } = $props();

	const COLORS: { value: Tone; label: string }[] = [
		{ value: "good", label: "Good" },
		{ value: "warn", label: "Warning" },
		{ value: "bad", label: "Bad" },
		{ value: "neutral", label: "Neutral" },
	];
	const FORMATS: { value: Format; label: string }[] = [
		{ value: "money", label: "Money" },
		{ value: "number", label: "Number" },
		{ value: "percent", label: "Percent" },
		{ value: "", label: "As is" },
		{ value: "text", label: "Text" },
	];
	const DIGITS = ["", "0", "1", "2", "3"];
	const KINDS: { kind: Part["kind"]; label: string }[] = [
		{ kind: "meter", label: "Meter" },
		{ kind: "bar", label: "Bar" },
		{ kind: "dots", label: "Dots" },
		{ kind: "split", label: "Split" },
	];
	const kindLabel = (kind: Part["kind"]) => KINDS.find((k) => k.kind === kind)?.label ?? kind;

	type Meter = Extract<Part, { kind: "meter" }>;
	const meter = $derived(model.parts.find((p): p is Meter => p.kind === "meter"));

	/** The names a field may use: every value's, or for a value, the ones above it. */
	const namesBefore = (index: number) =>
		model.values
			.slice(0, index)
			.map((v) => v.name.trim())
			.filter((name) => NAME.test(name));
	const names = $derived(namesBefore(model.values.length));
	const duplicate = (index: number) => namesBefore(index).includes(model.values[index].name.trim());

	function removePart(index: number) {
		const [removed] = model.parts.splice(index, 1);
		if (removed.kind === "meter" && model.badge?.mode === "meter") {
			model.badge = { mode: "fixed", text: model.badge.good, tone: "", toneFormula: "" };
		}
	}

	function addPart(kind: Part["kind"]) {
		model.parts.push(emptyPart(kind));
	}

	let picking = $state(false);
	let search = $state("");
	const glyph = $derived(GLYPHS.find((g) => g.name === model.icon));
	const matches = $derived(
		GLYPHS.filter((g: Glyph) =>
			`${g.name} ${g.words}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const higher = $derived(meter?.better !== "lower");
</script>

{#snippet slotField(slot: Slot, label: string, placeholder: string)}
	{#if slot.format === "text"}
		<input
			class="abt-input grow"
			aria-label={label}
			placeholder="Text, with formulas in braces"
			bind:value={slot.expr}
		/>
	{:else}
		<ExprField bind:value={slot.expr} {label} {placeholder} {names} {queries} />
	{/if}
	<select class="abt-input" aria-label="{label} format" bind:value={slot.format}>
		{#each FORMATS as format (format.value)}
			<option value={format.value}>{format.label}</option>
		{/each}
	</select>
	{#if slot.format === "number" || slot.format === "percent"}
		<select class="abt-input" aria-label="{label} decimal places" bind:value={slot.digits}>
			{#each DIGITS as digits (digits)}
				<option value={digits}
					>{digits === "" ? "Auto" : digits === "1" ? "1 decimal" : `${digits} decimals`}</option
				>
			{/each}
		</select>
	{/if}
{/snippet}

{#snippet colorField(owner: { tone: Tone; toneFormula: string }, label: string, auto: string)}
	<select
		class="abt-input"
		aria-label="{label} color"
		bind:value={owner.tone}
		onchange={() => (owner.toneFormula ??= "")}
	>
		<option value="">{auto}</option>
		{#each COLORS as color (color.value)}
			<option value={color.value}>{color.label}</option>
		{/each}
		<option value="formula">Formula</option>
	</select>
	{#if owner.tone === "formula"}
		<ExprField
			bind:value={owner.toneFormula}
			label="{label} color formula"
			placeholder="IF(saved >= goal, &quot;good&quot;, &quot;warn&quot;)"
			{names}
			{queries}
		/>
	{/if}
{/snippet}

{#snippet range(part: { from: string; to: string }, label: string)}
	<span class="word">from</span>
	<input
		class="abt-input short"
		aria-label="{label} range start"
		placeholder="0"
		bind:value={part.from}
	/>
	<span class="word">to</span>
	<input
		class="abt-input short"
		aria-label="{label} range end"
		placeholder="100%"
		bind:value={part.to}
	/>
{/snippet}

{#snippet remove(label: string, onclick: () => void)}
	<button
		type="button"
		class="abt-btn abt-btn--sm abt-btn--icon abt-btn--ghost"
		aria-label={label}
		{onclick}><X size={14} /></button
	>
{/snippet}

{#snippet add(label: string, onclick: () => void)}
	<button type="button" class="abt-btn abt-btn--sm abt-btn--ghost add" {onclick}
		><Plus size={14} />{label}</button
	>
{/snippet}

{#snippet dot(tone: Tone)}
	<span class="dot" data-tone={tone}></span>
{/snippet}

<div class="builder">
	<section class="sec">
		<header>
			<h4>Values</h4>
			{#if model.values.length}
				<span class="hint">Name a formula once, then use it in any field</span>
			{:else}
				<button
					type="button"
					class="abt-btn abt-btn--sm abt-btn--ghost add"
					title="Name a formula once, then use it in any field"
					onclick={() => model.values.push({ name: "", expr: "" })}
					><Plus size={14} />Add value</button
				>
			{/if}
		</header>
		{#each model.values as value, i (i)}
			<div class="row">
				<input
					class="abt-input name"
					class:is-invalid={!!value.name.trim() && (!NAME.test(value.name.trim()) || duplicate(i))}
					aria-label="Value {i + 1} name"
					placeholder="name"
					spellcheck="false"
					bind:value={value.name}
				/>
				<span class="word">=</span>
				<ExprField
					bind:value={value.expr}
					label="Value {i + 1} formula"
					placeholder="QUERY(&quot;income&quot;) - QUERY(&quot;spend&quot;)"
					names={namesBefore(i)}
					{queries}
				/>
				{@render remove(`Remove value ${i + 1}`, () => model.values.splice(i, 1))}
			</div>
		{/each}
		{#if model.values.length}
			{@render add("Add value", () => model.values.push({ name: "", expr: "" }))}
		{/if}
	</section>

	<section class="sec">
		<header>
			<h4>Card</h4>
		</header>
		<div class="fields">
			<span class="field">Value</span>
			<div class="row">
				{@render slotField(model.value.slot, "Value", 'QUERY("spend")')}
			</div>

			<span class="field">Label</span>
			<input
				class="abt-input"
				aria-label="Label after the value"
				placeholder="After the value, like / day"
				bind:value={model.value.suffix}
			/>

			<span class="field">Color</span>
			<div class="row">
				{@render colorField(model.value, "Value", meter ? "From meter" : "Default")}
			</div>

			<span class="field">Icon</span>
			<div class="row">
				<button
					type="button"
					class="abt-btn abt-btn--sm"
					aria-expanded={picking}
					onclick={() => (picking = !picking)}
				>
					{#if glyph}<GlyphIcon {glyph} size={16} />{glyph.name}{:else}None{/if}
				</button>
				{#if model.icon}
					{@render remove("Remove icon", () => {
						model.icon = "";
					})}
				{/if}
			</div>
			{#if picking}
				<div class="glyphs">
					<input
						class="abt-input"
						placeholder="Search icons"
						aria-label="Search icons"
						bind:value={search}
					/>
					<div class="grid">
						{#each matches as option (option.name)}
							<button
								type="button"
								class="abt-btn abt-btn--icon abt-btn--ghost"
								title={option.name}
								aria-label={option.name}
								aria-pressed={option.name === model.icon}
								onclick={() => {
									model.icon = option.name;
									picking = false;
								}}><GlyphIcon glyph={option} size={18} /></button
							>
						{/each}
					</div>
				</div>
			{/if}

			{#each model.notes as note, i (i)}
				<span class="field top">Note</span>
				<div class="stack">
					<div class="row">
						{@render slotField(note.slot, `Note ${i + 1} amount`, "Optional formula")}
						{@render remove(`Remove note ${i + 1}`, () => model.notes.splice(i, 1))}
					</div>
					<input
						class="abt-input"
						aria-label="Note {i + 1} text"
						placeholder="Text after it, like saved through last month"
						bind:value={note.text}
					/>
				</div>
			{/each}
		</div>
	</section>

	{#if model.badge}
		{@const badge = model.badge}
		<section class="sec">
			<header>
				<h4>Badge</h4>
				<div class="row">
					{#if meter}
						<div class="abt-seg abt-seg--sm" role="group" aria-label="Badge text">
							<button
								type="button"
								aria-pressed={badge.mode === "meter"}
								onclick={() => {
									if (badge.mode !== "meter") {
										model.badge = { ...meterBadge(), good: badge.text || "On track" };
									}
								}}>Follows meter</button
							>
							<button
								type="button"
								aria-pressed={badge.mode === "fixed"}
								onclick={() => {
									if (badge.mode !== "fixed") {
										model.badge = { mode: "fixed", text: badge.good, tone: "", toneFormula: "" };
									}
								}}>Fixed</button
							>
						</div>
					{/if}
					{@render remove("Remove badge", () => {
						model.badge = null;
					})}
				</div>
			</header>
			{#if badge.mode === "meter" && meter}
				<div class="bands">
					<label class="band">
						{@render dot("good")}<span class="word">Good</span>
						<input class="abt-input" aria-label="Badge when good" bind:value={badge.good} />
					</label>
					{#if meter.warn.trim()}
						<label class="band">
							{@render dot("warn")}<span class="word">Warning</span>
							<input class="abt-input" aria-label="Badge when warning" bind:value={badge.warn} />
						</label>
					{/if}
					{#if meter.bad.trim()}
						<label class="band">
							{@render dot("bad")}<span class="word">Bad</span>
							<input class="abt-input" aria-label="Badge when bad" bind:value={badge.bad} />
						</label>
					{/if}
				</div>
			{:else if badge.mode === "fixed"}
				<div class="stack">
					<input
						class="abt-input"
						aria-label="Badge"
						placeholder="Text, with formulas in braces"
						bind:value={badge.text}
					/>
					<div class="row">
						{@render colorField(badge, "Badge", meter ? "From meter" : "Neutral")}
					</div>
				</div>
			{/if}
		</section>
	{/if}

	{#each model.parts as part, i (i)}
		<section class="sec">
			<header>
				<h4>{kindLabel(part.kind)}</h4>
				{@render remove(`Remove ${kindLabel(part.kind).toLowerCase()}`, () => removePart(i))}
			</header>
			<div class="fields">
				{#if part.kind === "meter"}
					<span class="field">Measures</span>
					<div class="row">
						<ExprField
							bind:value={part.measure}
							label="Meter value"
							placeholder="rate"
							{names}
							{queries}
						/>
						{@render range(part, "Meter")}
					</div>

					<span class="field">Better</span>
					<div class="row">
						<div class="abt-seg abt-seg--sm" role="group" aria-label="Better when">
							<button
								type="button"
								aria-pressed={part.better === "higher"}
								onclick={() => (part.better = "higher")}>Higher</button
							>
							<button
								type="button"
								aria-pressed={part.better === "lower"}
								onclick={() => (part.better = "lower")}>Lower</button
							>
						</div>
					</div>

					<span class="field">Warning</span>
					<div class="row">
						{@render dot("warn")}
						<span class="word">{higher ? "below" : "from"}</span>
						<input
							class="abt-input short"
							aria-label="Warning threshold"
							placeholder={higher ? "20%" : "80%"}
							bind:value={part.warn}
						/>
					</div>

					<span class="field">Bad</span>
					<div class="row">
						{@render dot("bad")}
						<span class="word">{higher ? "below" : "from"}</span>
						<input
							class="abt-input short"
							aria-label="Bad threshold"
							placeholder="Optional"
							bind:value={part.bad}
						/>
					</div>
				{:else if part.kind === "bar"}
					<span class="field">Fill</span>
					<div class="row">
						<ExprField
							bind:value={part.fill}
							label="Bar fill"
							placeholder="QUERY(&quot;spend&quot;)"
							{names}
							{queries}
						/>
						{@render range(part, "Bar")}
					</div>

					<span class="field">Color</span>
					<div class="row">
						{@render colorField(part, "Bar", meter ? "From meter" : "Default")}
					</div>

					<span class="field top">Labels</span>
					<div class="stack">
						<div class="row">
							<input
								class="abt-input grow"
								aria-label="Start label"
								placeholder="At the start"
								bind:value={part.start}
							/>
							<input
								class="abt-input grow"
								aria-label="End label"
								placeholder="At the end"
								bind:value={part.end}
							/>
						</div>
						{#each part.ticks as tick, j (j)}
							<div class="row">
								<input
									class="abt-input grow"
									aria-label="Tick {j + 1} label"
									placeholder="Tick label"
									bind:value={tick.text}
								/>
								<span class="word">at</span>
								<input
									class="abt-input short"
									aria-label="Tick {j + 1} position"
									placeholder="50%"
									bind:value={tick.at}
								/>
								{@render remove(`Remove tick ${j + 1}`, () => part.ticks.splice(j, 1))}
							</div>
						{/each}
						{@render add("Add tick", () => part.ticks.push({ text: "", at: "" }))}
					</div>
				{:else if part.kind === "dots"}
					<span class="field">Filled</span>
					<div class="row">
						<ExprField
							bind:value={part.filled}
							label="Filled dots"
							placeholder="DAY(TODAY())"
							{names}
							{queries}
						/>
						<span class="word">of</span>
						<div class="total">
							<ExprField
								bind:value={part.total}
								label="Total dots"
								placeholder="31"
								{names}
								{queries}
							/>
						</div>
					</div>

					<span class="field">Color</span>
					<div class="row">
						{@render colorField(part, "Dots", "Default")}
					</div>
				{:else}
					{#each part.parts as piece, j (j)}
						<span class="field">Part {j + 1}</span>
						<div class="row">
							<input
								class="abt-input short"
								aria-label="Part {j + 1} label"
								placeholder="Label"
								bind:value={piece.label}
							/>
							{@render slotField(piece.amount, `Part ${j + 1} amount`, 'QUERY("needs")')}
							{#if part.parts.length > 2}
								{@render remove(`Remove part ${j + 1}`, () => part.parts.splice(j, 1))}
							{/if}
						</div>
					{/each}
					<span></span>
					{@render add("Add part", () => part.parts.push({ label: "", amount: emptySlot() }))}
				{/if}
			</div>
		</section>
	{/each}

	<div class="adds">
		<span class="field">Add</span>
		{#if !model.badge}
			<button
				type="button"
				class="abt-btn abt-btn--sm"
				onclick={() =>
					(model.badge = meter
						? meterBadge()
						: { mode: "fixed", text: "", tone: "", toneFormula: "" })}
				><Plus size={14} />Badge</button
			>
		{/if}
		<button
			type="button"
			class="abt-btn abt-btn--sm"
			onclick={() => model.notes.push({ slot: emptySlot(), text: "" })}
			><Plus size={14} />Note</button
		>
		{#each KINDS.filter((k) => k.kind !== "meter" || !meter) as option (option.kind)}
			<button type="button" class="abt-btn abt-btn--sm" onclick={() => addPart(option.kind)}
				><Plus size={14} />{option.label}</button
			>
		{/each}
	</div>
</div>

<style>
	.builder {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-4);
		align-self: stretch;
	}
	.sec {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-4);
		padding: var(--abt-space-4) var(--abt-space-5);
		/* As Actual's query cards beside it. */
		border: 1px solid var(--color-tableBorder);
		border-radius: var(--abt-radius);
		background: var(--color-tableBackground);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--abt-space-4);
		min-height: 24px; /* raw: a small button's height, so headers line up */
	}
	h4 {
		margin: 0;
		font-size: var(--abt-text-sm);
		font-weight: 600;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		color: var(--color-pageText);
	}
	.field {
		color: var(--abt-muted);
		font-size: var(--abt-text-base);
	}
	.fields {
		display: grid;
		grid-template-columns: 72px minmax(0, 1fr); /* raw: the longest field label */
		align-items: center;
		gap: var(--abt-space-3) var(--abt-space-4);
	}
	.top {
		align-self: start;
		padding-top: var(--abt-space-3);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--abt-space-3);
		min-width: 0;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-3);
		min-width: 0;
	}
	.grow {
		flex: 1;
		min-width: 120px; /* raw: a field stays wide enough to type in */
	}
	.name {
		width: 110px; /* raw: a short name */
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace; /* raw: code */
	}
	.short {
		width: 72px; /* raw: a percent or an amount */
	}
	.total {
		display: flex;
		width: 120px; /* raw: a short formula */
	}
	.word {
		color: var(--abt-muted);
		font-size: var(--abt-text-base);
	}
	.hint {
		color: var(--abt-muted);
		font-size: var(--abt-text-sm);
	}
	.add {
		align-self: flex-start;
		color: var(--abt-muted);
	}
	.adds {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--abt-space-3);
	}
	.adds .field {
		margin-right: var(--abt-space-3);
	}
	.bands {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-3);
	}
	.band {
		display: grid;
		grid-template-columns: max-content 64px minmax(0, 1fr); /* raw: the longest band name */
		align-items: center;
		gap: var(--abt-space-3);
	}
	.dot {
		width: 8px; /* raw: a status dot */
		height: 8px; /* raw: a status dot */
		border-radius: var(--abt-radius-pill);
		background: var(--abt-muted);
	}
	.dot[data-tone="good"] {
		background: var(--color-budgetNumberPositive);
	}
	.dot[data-tone="warn"] {
		background: var(--color-warningText);
	}
	.dot[data-tone="bad"] {
		background: var(--color-errorText);
	}
	.is-invalid {
		border-color: var(--color-errorText);
	}
	.glyphs {
		display: flex;
		flex-direction: column;
		grid-column: 2;
		gap: var(--abt-space-3);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(32px, 1fr)); /* raw: an icon button */
		max-height: 180px; /* raw: a few rows of icons */
		overflow-y: auto;
	}
	.grid [aria-pressed="true"] {
		background: var(--abt-selected-bg);
		color: var(--abt-selected-fg);
	}
</style>
