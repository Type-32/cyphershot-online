<script setup lang="ts">
import { coordinateLabel, type Point } from '#shared/game'

/** A 6×6 grid for the replay: the flag where it stood and the shot that went after it. */
const props = defineProps<{ target?: Point | null, guess?: Point | null, hit?: boolean }>()
const { t } = useI18n()
const at = (p: Point) => ({ cx: 6 + p.x * 12, cy: 6 + (5 - p.y) * 12 })
const label = computed(() => [
	props.target && t('admin.replay.flagAt', { point: coordinateLabel(props.target) }),
	props.guess && t('admin.replay.shotAt', { point: coordinateLabel(props.guess) }),
].filter(Boolean).join(', '))
</script>

<template>
	<svg viewBox="0 0 72 72" class="size-20 shrink-0 text-muted" role="img" :aria-label="label">
		<g stroke="currentColor" stroke-width="0.4" opacity="0.5">
			<line v-for="i in 6" :key="`v${i}`" :x1="i * 12 - 6" y1="6" :x2="i * 12 - 6" y2="66" />
			<line v-for="i in 6" :key="`h${i}`" x1="6" :y1="i * 12 - 6" x2="66" :y2="i * 12 - 6" />
		</g>
		<circle v-if="target" v-bind="at(target)" r="5" class="fill-primary/30 stroke-primary" stroke-width="1.2" />
		<g v-if="guess" :transform="`translate(${at(guess).cx} ${at(guess).cy})`" :class="hit ? 'text-success' : 'text-error'" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
			<path d="M-3.5 -3.5 L3.5 3.5 M3.5 -3.5 L-3.5 3.5" />
		</g>
	</svg>
</template>
