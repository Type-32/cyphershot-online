<script setup lang="ts">
import { motion } from 'motion-v'
import { seatCount } from '#shared/game'
import type { BoardView } from '#shared/rooms'

const props = defineProps<{
	/** Presented board, so cards deal in director order. */
	board: BoardView
	/** Latest allowed actions. */
	actions: BoardView['actions']
	seat: number
	locked: boolean
	warn: boolean
}>()

const { t } = useI18n()
const feedback = useFeedback()
const accept = useTemplateRef('accept')
const mine = computed(() => props.board.accepted.includes(props.seat))
const waiting = computed(() => seatCount(props.board.mode) - props.board.accepted.length)

watch(() => props.board.drawId, () => feedback('slide'))
onMounted(() => accept.value?.focus())
</script>

<template>
	<motion.section
		class="flex flex-col items-center gap-6 py-6"
		:initial="{ opacity: 0 }"
		:animate="{ opacity: 1 }"
		:exit="{ y: 80, scale: 0.8, opacity: 0 }"
		:transition="spring.snap"
		:aria-label="t('game.setup.title')"
	>
		<h2 class="font-brand text-xl uppercase tracking-[0.2em]">{{ t('game.setup.title') }}</h2>
		<p class="max-w-md text-center text-sm text-muted">{{ t('game.setup.hint') }}</p>
		<div class="flex flex-wrap justify-center gap-4">
			<AnimatePresence mode="popLayout">
				<motion.div
					v-for="(axis, i) in (['x', 'y'] as const)"
					:key="`${board.drawId}-${axis}`"
					:initial="{ y: -120, rotate: -12, opacity: 0 }"
					:animate="{ y: 0, rotate: i ? 2 : -2, opacity: 1, transition: { ...spring.pop, delay: i * beat.touch / 1000 } }"
					:exit="{ x: 320, rotate: 28, opacity: 0, transition: spring.snap }"
				>
					<GameAxisCard :pair="board.axes[axis]" :axis="axis" />
				</motion.div>
			</AnimatePresence>
		</div>
		<div class="flex flex-wrap items-start justify-center gap-3">
			<GameAction
				command="redraw"
				:body="{ drawId: board.drawId }"
				icon="i-lucide-refresh-ccw"
				color="neutral"
				variant="outline"
				:label="t('game.setup.redraw')"
				:disabled="locked || !actions.includes('redraw')"
			/>
			<GameAction
				v-if="!mine"
				ref="accept"
				command="accept"
				:body="{ drawId: board.drawId }"
				icon="i-lucide-check"
				:label="t('game.setup.accept')"
				:disabled="locked || !actions.includes('accept')"
				:pulse="warn"
			/>
			<p v-else class="flex h-8 items-center gap-2 font-mono text-sm text-success">
				<UIcon name="i-lucide-check" /> {{ t('game.setup.waiting', { count: waiting }, waiting) }}
			</p>
		</div>
	</motion.section>
</template>
