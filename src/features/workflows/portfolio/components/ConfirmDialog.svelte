<script lang="ts">
	import FormDialog from "./FormDialog.svelte";

	const {
		title,
		message,
		confirmLabel = "Delete",
		onConfirm,
		onClose,
	}: {
		title: string;
		message: string;
		confirmLabel?: string;
		onConfirm: () => Promise<void>;
		onClose: () => void;
	} = $props();
</script>

<FormDialog {title} submitLabel={confirmLabel} danger onSubmit={onConfirm} {onClose}>
	<p>{message}</p>
</FormDialog>
