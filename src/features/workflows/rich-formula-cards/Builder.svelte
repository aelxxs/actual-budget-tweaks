<script lang="ts">
	import { GLYPHS, type Glyph } from "@lib/glyphs";
	import GlyphIcon from "@lib/components/GlyphIcon.svelte";
	import { send } from "@lib/actual/actual-api";
	import { Plus, X } from "@lucide/svelte";
	import { SvelteSet } from "svelte/reactivity";
	import {
		type Format,
		type Level,
		type Model,
		type Part,
		type Slot,
		type Tone,
		DERIVED,
		NAME,
		derivedNames,
		extract,
		renameValue,
		repeats,
		usesOf,
		emptyBadge,
		emptyNote,
		emptyPart,
		emptySplitPart,
		hasTarget,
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

	const meter = $derived(model.parts.find((p) => p.kind === "meter"));
	const target = $derived(hasTarget(model));
	const status = $derived(model.status);

	/** The names a named value may use: the ones above it. */
	const namesBefore = (index: number) =>
		model.values
			.slice(0, index)
			.map((v) => v.name.trim())
			.filter((name) => NAME.test(name));
	const userNames = $derived(namesBefore(model.values.length));
	/** The names a card field may use: named values and the card's own. */
	const names = $derived([...userNames, ...derivedNames(model)]);
	const taken = (index: number) => {
		const name = model.values[index].name.trim();
		return (DERIVED as readonly string[]).includes(name) || namesBefore(index).includes(name);
	};

	let accounts = $state<string[]>([]);
	void send<{ name: string; closed?: boolean | number; tombstone?: boolean | number }[]>(
		"accounts-get",
	)
		.then((rows) => (accounts = rows.filter((a) => !a.closed && !a.tombstone).map((a) => a.name)))
		.catch(() => {});

	const available = $derived(derivedNames(model));
	const split = $derived(model.parts.find((p) => p.kind === "split"));
	const source = $derived(model.value.source);

	type Pickable = { kind: string; accounts: string[]; query: string; count: boolean };
	const choiceOf = (s: Pickable & { part?: number }) =>
		s.kind === "query" ? `query:${s.query}` : s.kind === "share" ? `share:${s.part}` : s.kind;
	function pickInto(s: Pickable & { part?: number }, choice: string) {
		if (choice.startsWith("query:")) {
			s.kind = "query";
			s.query = choice.slice("query:".length);
		} else if (choice.startsWith("share:")) {
			s.kind = "share";
			s.part = Number(choice.slice("share:".length));
		} else {
			s.kind = choice;
		}
	}
	function pickSource(choice: string) {
		pickInto(source, choice);
		const slot = model.value.slot;
		if (source.kind === "share") {
			slot.format = "percent";
		} else if (source.kind !== "custom" && (slot.format === "text" || slot.format === "percent")) {
			slot.format = "money";
		}
		if (source.kind !== "query" && model.value.modifier.kind === "perDay") {
			model.value.modifier.kind = "none";
		}
	}
	function pickModifier(kind: Model["value"]["modifier"]["kind"]) {
		model.value.modifier.kind = kind;
		if (kind === "percent") {
			model.value.slot.format = "percent";
		} else if (model.value.slot.format === "percent" && source.kind !== "share") {
			model.value.slot.format = kind === "divide" ? "number" : "money";
		}
	}
	function pickTarget(kind: Model["target"]["kind"]) {
		model.target.kind = kind;
		if (kind === "goal" && !model.target.query) {
			const source = model.value.source;
			model.target.query = source.kind === "query" && source.query ? source.query : queries[0];
		}
		if (!hasTarget(model) && model.status.kind === "target") {
			model.status.kind = "none";
		}
	}

	function addPart(kind: Part["kind"]) {
		model.parts.push(emptyPart(kind, model));
		if (kind === "meter" && model.status.kind !== "levels") {
			model.status.kind = "levels";
		}
	}

	let picking = $state(false);
	let search = $state("");
	const glyph = $derived(GLYPHS.find((g) => g.name === model.icon));
	const matches = $derived(
		GLYPHS.filter((g: Glyph) =>
			`${g.name} ${g.words}`.toLowerCase().includes(search.trim().toLowerCase()),
		),
	);
	const higher = $derived(status.better !== "lower");

	const repeated = $derived(repeats(model).slice(0, 3));
	/** A named value's name when its field was focused, so a rename can follow it everywhere. */
	let renaming = "";
	/** Why a named value can't be removed yet. */
	let blocked = $state<{ index: number; uses: string[] } | null>(null);
	function removeValue(index: number) {
		const name = model.values[index].name.trim();
		const uses = NAME.test(name) ? usesOf(model, name) : [];
		if (uses.length) {
			blocked = { index, uses };
			return;
		}
		blocked = null;
		model.values.splice(index, 1);
	}
	const list = (items: string[]) =>
		items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0];

	/** Optional fields show as a dashed chip until they're opened or hold text. */
	const opened = new SvelteSet<string>();
	const focusNow = (node: HTMLElement) => node.focus();
</script>

{#snippet slotField(slot: Slot, label: string, placeholder: string, text = true)}
	{#if slot.format === "text"}
		<input
			class="abt-input grow"
			aria-label={label}
			placeholder="Text, with formulas in braces"
			bind:value={slot.expr}
		/>
	{:else if text}
		<ExprField bind:value={slot.expr} {label} {placeholder} {names} {queries} />
	{/if}
	<select class="abt-input" aria-label="{label} format" bind:value={slot.format}>
		{#each FORMATS.filter((f) => text || f.value !== "text") as format (format.value)}
			<option value={format.value}>{format.label}</option>
		{/each}
	</select>
	{#if slot.format === "number" || slot.format === "percent"}
		<select class="abt-input" aria-label="{label} decimal places" bind:value={slot.digits}>
			{#each DIGITS as digits (digits)}
				<option value={digits}
					>{digits === ""
						? "Auto decimals"
						: digits === "1"
							? "1 decimal"
							: `${digits} decimals`}</option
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
		<option value="status">Color from status</option>
		<option value="">{auto}</option>
		{#each COLORS as color (color.value)}
			<option value={color.value}>{color.label}</option>
		{/each}
		<option value="formula">Custom formula…</option>
	</select>
	{#if owner.tone === "formula"}
		<ExprField
			bind:value={owner.toneFormula}
			label="{label} color formula"
			placeholder="e.g. IF(value >= target, &quot;good&quot;, &quot;warn&quot;)"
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

{#snippet optional(
	get: () => string,
	set: (text: string) => void,
	id: string,
	label: string,
	placeholder: string,
)}
	{#if get() || opened.has(id)}
		<input
			class="abt-input grow"
			aria-label={label}
			{placeholder}
			bind:value={get, set}
			use:focusNow
			onblur={() => opened.delete(id)}
		/>
	{:else}
		{@render add(label, () => opened.add(id))}
	{/if}
{/snippet}

{#snippet dot(tone: Tone)}
	<span class="dot" data-tone={tone}></span>
{/snippet}

{#snippet levelName(level: Level, label: string)}
	<input
		class="abt-input grow"
		aria-label="{label} name"
		placeholder={label}
		bind:value={status.names[level]}
	/>
{/snippet}

{#snippet basicPicker(picked: Pickable, label: string)}
	{#if picked.kind === "query"}
		<select class="abt-input" aria-label="{label} from the query" bind:value={picked.count}>
			<option value={false}>Total</option>
			<option value={true}>Count of transactions</option>
		</select>
	{:else if picked.kind === "accounts"}
		{#each picked.accounts as name, i (name)}
			<span class="pick"
				>{name}<button
					type="button"
					aria-label="Remove {name} from {label.toLowerCase()}"
					onclick={() => picked.accounts.splice(i, 1)}><X size={12} /></button
				></span
			>
		{/each}
		<select
			class="abt-input add-select"
			aria-label="Add an account to {label.toLowerCase()}"
			value=""
			onchange={(e) => {
				if (e.currentTarget.value) {
					picked.accounts.push(e.currentTarget.value);
				}
				e.currentTarget.value = "";
			}}
		>
			<option value="" disabled>{picked.accounts.length ? "+ Account" : "Pick an account"}</option>
			{#each accounts.filter((a) => !picked.accounts.includes(a)) as name (name)}
				<option value={name}>{name}</option>
			{/each}
		</select>
	{/if}
{/snippet}

{#snippet kindOptions(custom: boolean)}
	<option value="accounts">Account balance</option>
	{#each queries as name (name)}
		<option value="query:{name}">Query: {name}</option>
	{/each}
	{#if custom}
		<option value="custom">Custom formula…</option>
	{/if}
{/snippet}

{#snippet needs(what: string)}
	<span class="hint">Needs {what}</span>
{/snippet}

<div class="builder">
	{#each repeated as repeat (repeat.expr)}
		<div class="suggest">
			<code>{repeat.expr}</code>
			<span class="hint">is in {repeat.count} places. Name it once to change it in one spot.</span>
			<span class="spacer"></span>
			<button
				type="button"
				class="abt-btn abt-btn--sm"
				onclick={() => {
					extract(model, repeat.expr);
					blocked = null;
				}}>Name it</button
			>
		</div>
	{/each}
	{#if model.values.length}
		<section class="sec">
			<header>
				<h4>Named values</h4>
				<span class="hint">Name a formula once, then use it in any field</span>
			</header>
			{#each model.values as value, i (i)}
				<div class="row" class:edit={value.edit}>
					<input
						class="abt-input name"
						class:is-invalid={!!value.name.trim() && (!NAME.test(value.name.trim()) || taken(i))}
						aria-label="Value {i + 1} name"
						placeholder="name"
						spellcheck="false"
						bind:value={value.name}
						onfocus={() => (renaming = value.name.trim())}
						onchange={() => {
							renameValue(model, renaming, value.name.trim());
							renaming = value.name.trim();
						}}
					/>
					<span class="word">=</span>
					<ExprField
						bind:value={value.expr}
						label="Value {i + 1} formula"
						placeholder="e.g. QUERY(&quot;income&quot;) - QUERY(&quot;spend&quot;)"
						names={namesBefore(i)}
						{queries}
					/>
					{@render remove(`Remove value ${i + 1}`, () => removeValue(i))}
				</div>
				{#if value.edit}
					<span class="hint edit-hint">Change this to your own</span>
				{/if}
				{#if blocked?.index === i}
					<span class="hint blocked"
						>Used in {list(blocked.uses)}. Take it out there first, then remove it.</span
					>
				{/if}
			{/each}
			{@render add("Named value", () => model.values.push({ name: "", expr: "" }))}
		</section>
	{/if}

	<section class="sec">
		<header>
			<h4>Card</h4>
		</header>
		<div class="fields">
			<span class="field top">Value</span>
			<div class="stack">
				<div class="row">
					<select
						class="abt-input"
						aria-label="Value source"
						value={choiceOf(source)}
						onchange={(e) => pickSource(e.currentTarget.value)}
					>
						{@render kindOptions(false)}
						{#if split}
							<option value="split">Total of the split</option>
							{#each split.parts as piece, j (j)}
								<option value="share:{j}">Share of {piece.label.trim() || `part ${j + 1}`}</option>
							{/each}
						{/if}
						<option value="custom">Custom formula…</option>
					</select>
					{#if source.kind !== "custom"}
						{@render slotField(model.value.slot, "Value", "", false)}
					{/if}
				</div>
				{#if source.kind === "accounts" || source.kind === "query"}
					<div class="row">
						{@render basicPicker(source, "Value")}
					</div>
					{#if source.combine === "none"}
						<div class="row">
							{@render add("Minus or divided by", () => (source.combine = "minus"))}
						</div>
					{:else}
						<div class="row">
							<select class="abt-input" aria-label="Combine with" bind:value={source.combine}>
								<option value="minus">Minus</option>
								<option value="divide">Divided by</option>
							</select>
							<select
								class="abt-input"
								aria-label="Second source"
								value={choiceOf(source.other)}
								onchange={(e) => pickInto(source.other, e.currentTarget.value)}
							>
								{@render kindOptions(false)}
							</select>
							{@render basicPicker(source.other, "Second source")}
							<span class="spacer"></span>
							{@render remove("Remove the second source", () => (source.combine = "none"))}
						</div>
					{/if}
				{:else if source.kind === "custom"}
					<div class="row">
						{@render slotField(model.value.slot, "Value", 'e.g. QUERY("spend")')}
					</div>
				{:else if !split}
					{@render needs("a split")}
				{/if}
				<div class="row">
					<select
						class="abt-input"
						aria-label="Value shown as"
						value={model.value.modifier.kind}
						onchange={(e) =>
							pickModifier(e.currentTarget.value as Model["value"]["modifier"]["kind"])}
					>
						<option value="none">As it is</option>
						<option value="perDay" disabled={source.kind !== "query"}>Per day</option>
						<option value="percent" disabled={!target}>Percent of the target</option>
						<option value="divide">Divided by an amount</option>
					</select>
					{#if model.value.modifier.kind === "divide"}
						<input
							class="abt-input amount"
							aria-label="Divide the value by"
							placeholder="e.g. 6.00"
							inputmode="decimal"
							bind:value={model.value.modifier.divisor}
						/>
					{:else if model.value.modifier.kind === "perDay" && source.kind !== "query"}
						{@render needs("a query")}
					{:else if model.value.modifier.kind === "percent" && !target}
						{@render needs("a target")}
					{/if}
					{@render optional(
						() => model.value.suffix,
						(text) => (model.value.suffix = text),
						"suffix",
						"Label",
						"Optional, e.g. free lattes",
					)}
				</div>
			</div>

			<span class="field">Target</span>
			<div class="row">
				<select
					class="abt-input"
					aria-label="Target"
					value={model.target.kind}
					onchange={(e) => pickTarget(e.currentTarget.value as Model["target"]["kind"])}
				>
					<option value="none">None</option>
					<option value="fixed">Fixed amount</option>
					{#if queries.length}
						<option value="goal">Category goal</option>
					{/if}
					<option value="custom">Custom formula…</option>
				</select>
				{#if model.target.kind === "fixed"}
					<input
						class="abt-input amount"
						aria-label="Target amount"
						placeholder="e.g. 25,000"
						inputmode="decimal"
						bind:value={model.target.amount}
					/>
				{:else if model.target.kind === "goal"}
					<select class="abt-input" aria-label="Goal of the query" bind:value={model.target.query}>
						{#each queries as name (name)}
							<option value={name}>Goal of {name}'s categories</option>
						{/each}
					</select>
				{:else if model.target.kind === "custom"}
					<ExprField
						bind:value={model.target.expr}
						label="Target formula"
						placeholder="e.g. 25000"
						names={userNames}
						{queries}
					/>
				{/if}
			</div>

			{#if source.kind === "query"}
				<span class="field">Compare</span>
				<div class="row">
					<select class="abt-input" aria-label="Compare with" bind:value={model.compare.query}>
						<option value="">None</option>
						{#each queries.filter((q) => q !== source.query) as name (name)}
							<option value={name}>Query: {name}</option>
						{/each}
					</select>
					{#if model.compare.query}
						<label class="check"
							><input type="checkbox" bind:checked={model.compare.prorate} />Up to the same day of
							the month (an estimate)</label
						>
					{:else if queries.length < 2}
						<span class="hint">Add a query for the other period, such as last month</span>
					{/if}
				</div>
			{/if}

			<span class="field top">Status</span>
			<div class="stack">
				<div class="row">
					<select class="abt-input" aria-label="Status" bind:value={model.status.kind}>
						<option value="none">None</option>
						<option value="target" disabled={!target}>Good when the value reaches the target</option
						>
						<option value="levels">Thresholds</option>
					</select>
					{#if status.kind === "levels"}
						<div class="abt-seg abt-seg--sm" role="group" aria-label="Better when">
							<button
								type="button"
								aria-pressed={status.better === "higher"}
								onclick={() => (status.better = "higher")}>Higher is better</button
							>
							<button
								type="button"
								aria-pressed={status.better === "lower"}
								onclick={() => (status.better = "lower")}>Lower is better</button
							>
						</div>
					{/if}
				</div>
				{#if status.kind === "target"}
					{#if !target}
						{@render needs("a target")}
					{/if}
					<div class="bands two">
						<div class="band">
							{@render dot("good")}<span class="word">At target</span>
							{@render levelName("good", "Good")}
						</div>
						<div class="band">
							{@render dot("neutral")}<span class="word">Below</span>
							{@render levelName("below", "Below target")}
						</div>
					</div>
				{:else if status.kind === "levels"}
					<div class="bands">
						<div class="band">
							{@render dot("good")}<span class="word">Good</span><span></span>
							{@render levelName("good", "Good")}
						</div>
						<div class="band">
							{@render dot("warn")}<span class="word">{higher ? "Below" : "From"}</span>
							<input
								class="abt-input short"
								aria-label="Warning threshold"
								placeholder={higher ? "20%" : "80%"}
								bind:value={status.warn}
							/>
							{@render levelName("warn", "Warning")}
						</div>
						{#if status.bad || opened.has("bad")}
							<div class="band">
								{@render dot("bad")}<span class="word">{higher ? "Below" : "From"}</span>
								<input
									class="abt-input short"
									aria-label="Bad threshold"
									placeholder={higher ? "10%" : "90%"}
									bind:value={status.bad}
									use:focusNow
									onblur={() => opened.delete("bad")}
								/>
								{@render levelName("bad", "Bad")}
							</div>
						{:else}
							{@render add("Bad level", () => opened.add("bad"))}
						{/if}
					</div>
				{/if}
			</div>

			{#each model.notes as note, i (i)}
				<span class="field top">Note</span>
				<div class="stack">
					<div class="row">
						<select class="abt-input" aria-label="Note {i + 1}" bind:value={note.preset}>
							<option value="remaining" disabled={!target}>Left to the target</option>
							<option value="previous" disabled={!available.includes("previous")}
								>Last period</option
							>
							<option value="custom">Custom</option>
						</select>
						{#if note.preset === "remaining" && !target}
							{@render needs("a target")}
						{:else if note.preset === "previous" && !available.includes("previous")}
							{@render needs("a comparison")}
						{/if}
						<span class="spacer"></span>
						{@render remove(`Remove note ${i + 1}`, () => model.notes.splice(i, 1))}
					</div>
					{#if note.preset === "custom"}
						<div class="row">
							{@render slotField(note.slot, `Note ${i + 1} amount`, "Optional, e.g. remaining")}
						</div>
						<input
							class="abt-input"
							aria-label="Note {i + 1} text"
							placeholder="Optional, e.g. saved through last month"
							bind:value={note.text}
						/>
					{/if}
				</div>
			{/each}

			<span class="field">Style</span>
			<div class="row">
				{#if glyph}
					<button
						type="button"
						class="abt-btn abt-btn--sm"
						aria-label="Icon: {glyph.name}"
						aria-expanded={picking}
						onclick={() => (picking = !picking)}><GlyphIcon {glyph} size={16} />{glyph.name}</button
					>
					{@render remove("Remove icon", () => {
						model.icon = "";
					})}
				{:else}
					{@render add("Icon", () => (picking = !picking))}
				{/if}
				{@render colorField(model.value, "Value", meter ? "Color from meter" : "Default color")}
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
		</div>
	</section>

	{#if model.badge}
		{@const badge = model.badge}
		<section class="sec">
			<header>
				<h4>Badge</h4>
				{@render remove("Remove badge", () => {
					model.badge = null;
				})}
			</header>
			<div class="stack">
				<div class="row">
					<select class="abt-input" aria-label="Badge" bind:value={badge.mode}>
						<option value="percent" disabled={!target}>Percent of the target</option>
						<option value="status" disabled={status.kind === "none"}>Status name</option>
						<option value="previous" disabled={!available.includes("previous")}
							>Compared with last period</option
						>
						<option value="next" disabled={!available.includes("next")}>Next milestone</option>
						<option value="custom">Custom</option>
					</select>
					{#if badge.mode === "percent" && !target}
						{@render needs("a target")}
					{:else if badge.mode === "previous" && !available.includes("previous")}
						{@render needs("a comparison")}
					{:else if badge.mode === "next" && !available.includes("next")}
						{@render needs("a bar with ticks")}
					{:else if badge.mode === "status" && status.kind === "none"}
						{@render needs("a status")}
					{:else if badge.mode === "status"}
						<span class="hint">The names come from Status</span>
					{/if}
				</div>
				{#if badge.mode === "custom"}
					<input
						class="abt-input"
						aria-label="Badge text"
						placeholder="e.g. {'{'}progress | percent} of goal"
						bind:value={badge.text}
					/>
				{/if}
				{#if badge.mode !== "status"}
					<div class="row">
						{@render colorField(badge, "Badge", meter ? "Color from meter" : "Neutral color")}
					</div>
				{/if}
			</div>
		</section>
	{/if}

	{#each model.parts as part, i (i)}
		<section class="sec">
			<header>
				<h4>{kindLabel(part.kind)}</h4>
				{@render remove(`Remove ${kindLabel(part.kind).toLowerCase()}`, () =>
					model.parts.splice(i, 1),
				)}
			</header>
			<div class="fields">
				{#if part.kind === "meter"}
					<span class="field">Measures</span>
					<div class="row">
						<select class="abt-input" aria-label="Meter measures" bind:value={part.preset}>
							<option value="value">The value</option>
							<option value="custom">Custom formula…</option>
						</select>
						{#if part.preset === "custom"}
							<ExprField
								bind:value={part.measure}
								label="Meter value"
								placeholder="e.g. rate"
								{names}
								{queries}
							/>
						{/if}
						{@render range(part, "Meter")}
					</div>

					<span class="field">Bands</span>
					<div class="row">
						{#if status.kind === "levels"}
							<span class="hint">From the status thresholds</span>
						{:else}
							{@render needs("status thresholds")}
							<button
								type="button"
								class="abt-btn abt-btn--sm"
								onclick={() => (model.status.kind = "levels")}>Use thresholds</button
							>
						{/if}
					</div>
				{:else if part.kind === "bar"}
					<span class="field">Fill</span>
					<div class="row">
						<select class="abt-input" aria-label="Bar fill" bind:value={part.preset}>
							<option value="progress" disabled={!target}>Progress to the target</option>
							<option value="value">The value</option>
							<option value="custom">Custom formula…</option>
						</select>
						{#if part.preset === "progress" && !target}
							{@render needs("a target")}
						{/if}
						{#if part.preset === "custom"}
							<ExprField
								bind:value={part.fill}
								label="Bar fill"
								placeholder="e.g. QUERY(&quot;spend&quot;)"
								{names}
								{queries}
							/>
						{/if}
						{#if part.preset !== "progress"}
							{@render range(part, "Bar")}
						{/if}
					</div>

					<span class="field">Color</span>
					<div class="row">
						{@render colorField(part, "Bar", meter ? "Color from meter" : "Default color")}
					</div>

					<span class="field top">Labels</span>
					<div class="stack">
						<div class="row">
							{@render optional(
								() => part.start,
								(text) => (part.start = text),
								`bar-${i}-start`,
								"Start label",
								"Optional, e.g. $0",
							)}
							{#if part.endPreset === "target" && target}
								<span class="pick"
									>Target<button
										type="button"
										aria-label="Use your own end label"
										onclick={() => (part.endPreset = "custom")}><X size={12} /></button
									></span
								>
							{:else}
								{@render optional(
									() => part.end,
									(text) => (part.end = text),
									`bar-${i}-end`,
									"End label",
									"Optional, e.g. {target | money} goal",
								)}
								{#if target && !part.end}
									{@render add("Target", () => (part.endPreset = "target"))}
								{/if}
							{/if}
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
						{@render add("Tick", () => part.ticks.push({ text: "", at: "" }))}
					</div>
				{:else if part.kind === "dots"}
					<span class="field">Filled</span>
					<div class="row">
						<ExprField
							bind:value={part.filled}
							label="Filled dots"
							placeholder="e.g. DAY(TODAY())"
							{names}
							{queries}
						/>
						<span class="word">of</span>
						<div class="total">
							<ExprField
								bind:value={part.total}
								label="Total dots"
								placeholder="e.g. 31"
								{names}
								{queries}
							/>
						</div>
					</div>

					<span class="field">Color</span>
					<div class="row">
						{@render colorField(part, "Dots", "Default color")}
					</div>
				{:else}
					{#each part.parts as piece, j (j)}
						<span class="field top">Part {j + 1}</span>
						<div class="stack">
							<div class="row">
								<input
									class="abt-input short"
									aria-label="Part {j + 1} label"
									placeholder="e.g. Needs"
									bind:value={piece.label}
								/>
								<select
									class="abt-input"
									aria-label="Part {j + 1} source"
									value={choiceOf(piece.source)}
									onchange={(e) => pickInto(piece.source, e.currentTarget.value)}
								>
									{@render kindOptions(true)}
								</select>
								{#if piece.source.kind !== "custom"}
									{@render slotField(piece.amount, `Part ${j + 1} amount`, "", false)}
								{/if}
								<span class="spacer"></span>
								{#if part.parts.length > 2}
									{@render remove(`Remove part ${j + 1}`, () => part.parts.splice(j, 1))}
								{/if}
							</div>
							<div class="row">
								{#if piece.source.kind === "custom"}
									{@render slotField(piece.amount, `Part ${j + 1} amount`, 'e.g. QUERY("needs")')}
								{:else}
									{@render basicPicker(piece.source, `Part ${j + 1}`)}
								{/if}
							</div>
						</div>
					{/each}
					<span></span>
					{@render add("Part", () => part.parts.push(emptySplitPart()))}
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
				onclick={() => (model.badge = emptyBadge(model))}><Plus size={14} />Badge</button
			>
		{/if}
		<button
			type="button"
			class="abt-btn abt-btn--sm"
			onclick={() => model.notes.push(emptyNote(model))}><Plus size={14} />Note</button
		>
		{#each KINDS.filter((k) => k.kind !== "meter" || !meter) as option (option.kind)}
			<button type="button" class="abt-btn abt-btn--sm" onclick={() => addPart(option.kind)}
				><Plus size={14} />{option.label}</button
			>
		{/each}
		{#if !model.values.length}
			<button
				type="button"
				class="abt-btn abt-btn--sm"
				title="Name a formula once, then use it in any field"
				onclick={() => model.values.push({ name: "", expr: "" })}
				><Plus size={14} />Named value</button
			>
		{/if}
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
		color: var(--abt-accent-text);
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
	.spacer {
		flex: 1;
	}
	.suggest {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--abt-space-3);
		padding: var(--abt-space-3) var(--abt-space-4);
		border: 1px solid var(--abt-accent-3);
		border-radius: var(--abt-radius);
		background: var(--abt-accent-1);
	}
	.suggest code {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace; /* raw: code */
		font-size: var(--abt-text-base);
	}
	.edit .name {
		box-shadow: 0 0 0 1px var(--abt-accent-4);
	}
	.edit-hint {
		color: var(--abt-accent-text);
	}
	.blocked {
		color: var(--color-errorText);
	}
	.check {
		display: inline-flex;
		align-items: center;
		gap: var(--abt-space-2);
		color: var(--abt-muted);
		font-size: var(--abt-text-base);
	}
	.name {
		width: 110px; /* raw: a short name */
		border-color: transparent;
		background: var(--abt-selected-bg);
		color: var(--abt-selected-fg);
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace; /* raw: code */
	}
	.short {
		width: 72px; /* raw: a percent or an amount */
	}
	.amount {
		width: 120px; /* raw: a money amount */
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
		border: 1px dashed var(--abt-ink-5);
		color: var(--abt-muted);
	}
	.add-select {
		border-style: dashed;
		background-color: transparent;
		color: var(--abt-muted);
	}
	.builder :global(.abt-input::placeholder) {
		color: var(--abt-subtle);
	}
	.pick {
		display: inline-flex;
		align-items: center;
		gap: var(--abt-space-2);
		height: var(--abt-control-h-sm);
		padding: 0 var(--abt-space-2) 0 var(--abt-space-3);
		border-radius: var(--abt-radius-sm);
		background: var(--abt-fill);
		font-size: var(--abt-text-base);
	}
	.pick button {
		display: grid;
		place-items: center;
		padding: var(--abt-space-1);
		border: 0;
		border-radius: var(--abt-radius-sm);
		background: none;
		color: var(--abt-muted);
		cursor: pointer;
	}
	.pick button:hover {
		background: var(--abt-fill-hover);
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
		grid-template-columns: max-content 64px 72px minmax(
				0,
				1fr
			); /* raw: a level name, then a threshold */
		align-items: center;
		gap: var(--abt-space-3);
	}
	.two .band {
		grid-template-columns: max-content 64px minmax(0, 1fr); /* raw: a level name */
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
