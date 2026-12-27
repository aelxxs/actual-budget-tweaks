<script lang="ts">
	import type { Tone } from "./parse";

	const { text, tone }: { text: string; tone: Tone } = $props();
</script>

<span class="badge" data-tone={tone}>{text}</span>

<style>
	.badge {
		align-self: flex-start;
		max-width: 100%;
		overflow: hidden;
		padding: var(--abt-space-1) var(--abt-space-3);
		border-radius: var(--abt-radius-pill);
		background: var(--tone-bg, var(--abt-ink-2));
		color: var(--tone, var(--abt-muted));
		font-size: var(--abt-text-base);
		font-weight: 600;
		line-height: 1.4;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>
