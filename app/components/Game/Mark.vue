<script setup lang="ts">
import { motion } from 'motion-v'

defineProps<{ kind: 'hit' | 'miss' | 'ring' }>()

const circle = 'M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20'
const strokes = {
	hit: [circle, 'M7.5 12.5l3 3l6-7'],
	miss: ['M6 6L18 18', 'M18 6L6 18'],
	ring: [circle],
}
const ink = { hit: 'text-primary', miss: 'text-muted', ring: 'text-highlighted' }
const stroke = beat.touch * 2 / 1000 // seconds per marker stroke
</script>

<template>
	<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="overflow-visible" :class="ink[kind]" aria-hidden="true">
		<motion.path
			v-for="(d, i) in strokes[kind]"
			:key="d"
			:d="d"
			:initial="{ pathLength: 0 }"
			:animate="{ pathLength: 1 }"
			:transition="{ duration: stroke, delay: i * stroke, ease: 'easeOut' }"
		/>
	</svg>
</template>
