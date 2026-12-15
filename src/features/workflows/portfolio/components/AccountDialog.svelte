<script lang="ts">
	import { newId, portfolio, save } from "../lib/store.svelte";
	import type { PortfolioAccount } from "../lib/types";
	import Field from "./Field.svelte";
	import FormDialog from "./FormDialog.svelte";

	const { account, onClose }: { account?: PortfolioAccount; onClose: () => void } = $props();

	// A copy to edit; the dialog is mounted anew for each account.
	// svelte-ignore state_referenced_locally
	const draft = $state<PortfolioAccount>(
		account
			? { ...account }
			: {
					id: newId(),
					name: "",
					provider: "",
					reference: "",
					ownerId: null,
					actualAccountId: null,
					archived: false,
				},
	);

	// One portfolio account per account in Actual, so a balance is never compared twice.
	const linkable = $derived(
		portfolio.actualAccounts.filter(
			(a) =>
				a.id === draft.actualAccountId ||
				(!a.closed &&
					!portfolio.data.accounts.some((p) => p.id !== draft.id && p.actualAccountId === a.id)),
		),
	);
</script>

<FormDialog
	title={account ? "Edit account" : "Add account"}
	valid={!!draft.name.trim()}
	onSubmit={() => save("account", { ...$state.snapshot(draft), name: draft.name.trim() })}
	{onClose}
>
	<Field label="Name" wide>
		<input class="abt-input" bind:value={draft.name} placeholder="Long-term investments" />
	</Field>
	<Field label="Bank or broker (optional)">
		<input class="abt-input" bind:value={draft.provider} />
	</Field>
	<Field label="Reference (optional)">
		<input class="abt-input" bind:value={draft.reference} placeholder="•••• 1234" />
	</Field>
	{#if portfolio.data.owners.length}
		<Field label="Owner" hint="New transactions in this account start out assigned to them." wide>
			<select class="abt-input" bind:value={draft.ownerId}>
				<option value={null}>No one</option>
				{#each portfolio.data.owners as owner (owner.id)}
					<option value={owner.id}>{owner.name}</option>
				{/each}
			</select>
		</Field>
	{/if}
	<Field
		label="Linked account in Actual"
		hint="Shows both balances side by side. The account in Actual is never changed."
		wide
	>
		<select class="abt-input" bind:value={draft.actualAccountId}>
			<option value={null}>Not linked</option>
			{#each linkable as actual (actual.id)}
				<option value={actual.id}>{actual.name}{actual.closed ? " (closed)" : ""}</option>
			{/each}
		</select>
	</Field>
</FormDialog>
