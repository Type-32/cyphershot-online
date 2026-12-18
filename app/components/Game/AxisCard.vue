<script setup lang="ts">
import { motion } from 'motion-v'

defineProps<{
	pair: readonly [string, string]
	axis: 'x' | 'y'
	/** Turning true flashes the card once, e.g. when a clue used one of its words. */
	flash?: boolean
}>()
const { t } = useI18n()
const depth = 800 // px of perspective for the 3D flip
</script>

<template>
	<motion.div
		:initial="{ rotateY: -90, opacity: 0 }"
		:animate="{ rotateY: 0, opacity: 1 }"
		:transition="spring.pop"
		:style="{ transformPerspective: depth }"
	>
		<div class="dossier rounded-sm px-4 py-3" :class="{ 'animate-nudge ring-2 ring-error': flash }">
			<p class="font-mono text-xs tracking-widest text-muted uppercase">
				{{ t(`board.axis.${axis}`) }}
			</p>
			<p class="flex items-center gap-2 font-brand text-lg text-highlighted" :aria-label="t('board.axis.range', { low: pair[0], high: pair[1] })">
				<span>{{ pair[0] }}</span>
				<UIcon :name="axis === 'x' ? 'i-lucide-arrow-right' : 'i-lucide-arrow-up'" class="size-4 shrink-0 text-muted" />
				<span>{{ pair[1] }}</span>
			</p>
		</div>
	</motion.div>
</template>
