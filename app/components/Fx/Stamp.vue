<script setup lang="ts">
import { motion } from 'motion-v'

const props = withDefaults(defineProps<{
	label: string
	/** `ink`: the surrounding text colour, e.g. a newspaper's own ink. */
	color?: 'primary' | 'error' | 'success' | 'neutral' | 'team' | 'ink'
	tilt?: number
	silent?: boolean
}>(), { color: 'primary', tilt: -8, silent: false })

const ink = {
	primary: 'text-primary',
	error: 'text-error',
	success: 'text-success',
	neutral: 'text-muted',
	team: 'text-(--team)',
	ink: 'text-current',
}
const feedback = useFeedback()
onMounted(() => {
	if (!props.silent) feedback('stamp')
})
</script>

<template>
	<motion.span
		:initial="{ scale: 2.4, opacity: 0, rotate: tilt * 2 }"
		:animate="{ scale: 1, opacity: 1, rotate: tilt }"
		:exit="{ opacity: 0, scale: 1.15, transition: { duration: 0.2 } }"
		:transition="spring.slam"
		class="pointer-events-none inline-block select-none whitespace-nowrap border-[3px] border-double border-current px-2 py-0.5 font-brand text-lg uppercase leading-tight tracking-[0.2em] opacity-90"
		:class="ink[color]"
	>
		{{ label }}
	</motion.span>
</template>
