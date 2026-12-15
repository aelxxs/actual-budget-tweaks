<script lang="ts">
	import { newId, portfolio, save } from "../lib/store.svelte";
	import type { Owner, Profile } from "../lib/types";
	import Field from "./Field.svelte";
	import FormDialog from "./FormDialog.svelte";

	/** Adds or renames an owner, or a profile with the owners in it. */
	const {
		kind,
		item,
		onClose,
	}: { kind: "owner" | "profile"; item?: Owner | Profile; onClose: () => void } = $props();

	// The dialog is mounted anew for each item.
	// svelte-ignore state_referenced_locally
	const id = item?.id ?? newId();
	// svelte-ignore state_referenced_locally
	let name = $state(item?.name ?? "");
	// svelte-ignore state_referenced_locally
	let ownerIds = $state<string[]>(item && "ownerIds" in item ? [...item.ownerIds] : []);

	const taken = $derived(
		(kind === "owner" ? portfolio.data.owners : portfolio.data.profiles).some(
			(other) => other.id !== id && other.name.toLowerCase() === name.trim().toLowerCase(),
		),
	);
	const submit = () =>
		kind === "owner"
			? save("owner", { id, name: name.trim() })
			: save("profile", { id, name: name.trim(), ownerIds: $state.snapshot(ownerIds) });
</script>

<FormDialog
	title="{item ? 'Edit' : 'Add'} {kind}"
	valid={!!name.trim() && !taken && (kind === "owner" || ownerIds.length > 0)}
	onSubmit={submit}
	{onClose}
>
	<Field label="Name" error={taken ? "That name is already used." : null} wide>
		<input class="abt-input" placeholder={kind === "profile" ? "Parents" : ""} bind:value={name} />
	</Field>
	{#if kind === "profile"}
		<fieldset>
			<legend>Owners in this profile</legend>
			{#each portfolio.data.owners as owner (owner.id)}
				<label>
					<input type="checkbox" value={owner.id} bind:group={ownerIds} />
					{owner.name}
				</label>
			{/each}
		</fieldset>
	{/if}
</FormDialog>

<style>
	fieldset {
		grid-column: 1 / -1;
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-3);
		margin: 0;
		padding: 0;
		border: 0;
	}
	legend {
		padding: 0 0 var(--abt-space-3);
		font-size: var(--abt-text-sm);
		font-weight: 500;
		color: var(--abt-muted);
	}
	label {
		display: flex;
		align-items: center;
		gap: var(--abt-space-3);
	}
	input[type="checkbox"] {
		margin: 0;
		accent-color: var(--abt-accent);
	}
</style>
