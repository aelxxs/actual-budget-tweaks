<script lang="ts" generics="T extends { id: string; name: string }">
	import { createLogger } from "@lib/logger";
	import { GripVertical } from "@lucide/svelte";
	import { tick, type Snippet } from "svelte";
	import type { Ordered } from "../lib/records";
	import { setOrder } from "../lib/store.svelte";

	/** Owners or profiles, put in order by dragging or with the arrow keys. */
	const { kind, items, row }: { kind: Ordered; items: T[]; row: Snippet<[T]> } = $props();

	const log = createLogger("portfolio");
	let list: HTMLUListElement;
	let dragged = $state<string | null>(null);
	let over = $state<{ id: string; after: boolean } | null>(null);
	let failed = $state(false);

	async function move(id: string, to: number) {
		const ids = items.map((item) => item.id);
		const from = ids.indexOf(id);
		if (from === to || to < 0 || to >= ids.length) {
			return;
		}
		ids.splice(from, 1);
		ids.splice(to, 0, id);
		failed = false;
		try {
			await setOrder(kind, ids);
		} catch (err) {
			log.error("failed to save the order", err);
			failed = true;
		}
	}

	function onDragStart(e: DragEvent, id: string) {
		dragged = id;
		const item = (e.currentTarget as HTMLElement).closest("li");
		if (e.dataTransfer) {
			e.dataTransfer.effectAllowed = "move";
			e.dataTransfer.setData("text/plain", id);
			if (item) {
				e.dataTransfer.setDragImage(item, 16, 16);
			}
		}
	}

	function onDragOver(e: DragEvent, id: string) {
		if (!dragged) {
			return;
		}
		e.preventDefault();
		const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
		over = id === dragged ? null : { id, after: e.clientY > box.top + box.height / 2 };
	}

	function onDrop(e: DragEvent) {
		if (!dragged) {
			return;
		}
		e.preventDefault();
		const id = dragged;
		const target = over;
		endDrag();
		if (target) {
			const rest = items.filter((item) => item.id !== id);
			const at = rest.findIndex((item) => item.id === target.id);
			void move(id, at + (target.after ? 1 : 0));
		}
	}

	function endDrag() {
		dragged = null;
		over = null;
	}

	async function onKey(e: KeyboardEvent, id: string) {
		const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
		if (!step) {
			return;
		}
		e.preventDefault();
		void move(id, items.findIndex((item) => item.id === id) + step);
		// Moving a row in the page takes the focus off its handle.
		await tick();
		list.querySelector<HTMLElement>(`[data-handle="${id}"]`)?.focus();
	}
</script>

<ul bind:this={list}>
	{#each items as item (item.id)}
		<li
			class:dragged={dragged === item.id}
			class:before={over?.id === item.id && !over.after}
			class:after={over?.id === item.id && over.after}
			ondragover={(e) => onDragOver(e, item.id)}
			ondrop={onDrop}
		>
			{#if items.length > 1}
				<button
					type="button"
					class="handle abt-btn abt-btn--sm abt-btn--icon abt-btn--ghost"
					draggable="true"
					data-handle={item.id}
					title="Drag, or use the arrow keys"
					aria-label="Move {item.name}"
					ondragstart={(e) => onDragStart(e, item.id)}
					ondragend={endDrag}
					onkeydown={(e) => onKey(e, item.id)}><GripVertical size={14} /></button
				>
			{/if}
			{@render row(item)}
		</li>
	{/each}
</ul>
{#if failed}
	<p role="alert">Couldn't save the order. Try again.</p>
{/if}

<style>
	ul {
		display: flex;
		flex-direction: column;
		gap: var(--abt-space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		position: relative;
		display: flex;
		align-items: center;
		font-size: var(--abt-text-md);
	}
	.dragged {
		opacity: 0.4;
	}
	.before::after,
	.after::after {
		content: "";
		position: absolute;
		left: 0;
		right: 0;
		height: 2px;
		background: var(--abt-accent);
		pointer-events: none;
	}
	.before::after {
		top: -3px;
	}
	.after::after {
		bottom: -3px;
	}
	.handle {
		flex-shrink: 0;
		color: var(--abt-muted);
		cursor: grab;
	}
	p {
		margin: 0;
		font-size: var(--abt-text-base);
		color: var(--color-errorText);
	}
</style>
