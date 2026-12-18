<script setup lang="ts">
import { motion } from 'motion-v'

/** `left` of `total` milliseconds remain; empties clockwise. */
const props = defineProps<{ left: number, total: number, label: string }>()
const fraction = computed(() => Math.min(1, Math.max(0, props.left / props.total)))
const seconds = computed(() => Math.ceil(Math.max(0, props.left) / 1000))
</script>

<template>
	<div class="relative size-16 shrink-0" role="timer" :aria-label="label">
		<svg viewBox="0 0 40 40" class="size-full -rotate-90">
			<circle cx="20" cy="20" r="16" fill="none" stroke-width="3" class="stroke-(--ui-border-accented)" />
			<motion.circle
				cx="20" cy="20" r="16" fill="none" stroke-width="3" stroke-linecap="round" class="stroke-error"
				:initial="{ pathLength: 1 }"
				:animate="{ pathLength: fraction }"
				:exit="{ pathLength: 1, opacity: 0 }"
				:transition="spring.drift"
			/>
		</svg>
		<span class="absolute inset-0 grid place-items-center font-mono text-sm tabular-nums" aria-hidden="true">{{ seconds }}</span>
	</div>
</template>
