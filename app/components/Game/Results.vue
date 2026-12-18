<script setup lang="ts">
import { motion } from 'motion-v'
import { TransitionPresets } from '@vueuse/core'
import type { BoardView } from '#shared/rooms'

const props = defineProps<{ board: BoardView }>()
defineEmits<{ dismiss: [] }>()

const { t } = useI18n()
const calm = useCalm()
const feedback = useFeedback()
const lobby = useTemplateRef('lobby')

const started = ref(0)
const progress = useTransition(started, { duration: calm.value ? 0 : beat.long, transition: TransitionPresets.easeOutCubic })
const teams = computed(() => {
	const score = props.board.score
	return 'coop' in score
		? [{ team: 'coop' as const, score: score.coop, total: 6 }]
		: (['red', 'blue'] as const).map(team => ({ team, score: score[team], total: Math.max(3, props.board.round) }))
})
const outcome = computed(() => props.board.outcome)
const title = computed(() => outcome.value === 'draw' ? t('game.results.draw') : outcome.value === 'coop' ? t('game.results.complete') : t('game.results.wins', { team: t(`teams.${outcome.value}`) }))
const coopScore = computed(() => 'coop' in props.board.score ? props.board.score.coop : 0)

// Paper scraps: at most 24 particles, falling over two long beats.
const fall = { duration: (beat.long * 2) / 1000, ease: 'easeIn' } as const
const scraps = Array.from({ length: 24 }, (_, i) => ({
	left: Math.random() * 100,
	delay: Math.random(),
	spin: (Math.random() - 0.5) * 720,
	team: outcome.value === 'draw' ? (i % 2 ? 'red' : 'blue') : outcome.value ?? 'coop',
}))

onMounted(() => {
	started.value = 1
	feedback('win')
	lobby.value?.$el?.focus()
})
</script>

<template>
	<motion.section
		class="dossier relative isolate overflow-hidden px-4 py-8 text-center"
		:initial="{ scale: 0.9, opacity: 0 }"
		:animate="{ scale: 1, opacity: 1 }"
		:exit="{ scaleY: 0, opacity: 0 }"
		:transition="spring.pop"
		:aria-label="t('game.results.label')"
	>
		<template v-if="outcome === 'draw'">
			<motion.div data-team="red" class="absolute inset-y-0 left-0 -z-10 w-1/2 bg-(--team) opacity-15" :initial="{ x: '-100%' }" :animate="{ x: 0 }" :transition="spring.drift" />
			<motion.div data-team="blue" class="absolute inset-y-0 right-0 -z-10 w-1/2 bg-(--team) opacity-15" :initial="{ x: '100%' }" :animate="{ x: 0 }" :transition="spring.drift" />
		</template>

		<div class="mb-6 flex justify-center">
			<FxStamp :label="title" :color="outcome === 'draw' ? 'neutral' : 'primary'" class="text-2xl!" silent />
		</div>

		<div class="flex flex-wrap justify-center gap-10">
			<div v-for="item in teams" :key="item.team" :data-team="item.team" class="relative flex flex-col items-center gap-2">
				<motion.span
					v-if="item.team === outcome || outcome === 'coop'"
					class="pointer-events-none absolute left-1/2 top-6 -z-10 size-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--team)"
					:initial="{ scale: 0, opacity: 0.4 }"
					:animate="{ scale: 40, opacity: 0.15 }"
					:transition="{ ...spring.drift, delay: beat.long / 1000 }"
				/>
				<span class="font-brand text-sm uppercase tracking-[0.2em] text-(--team)">{{ t(`teams.${item.team}`) }}</span>
				<span class="font-mono text-6xl tabular-nums">{{ Math.round(progress * item.score) }}</span>
				<GameScorePips :filled="item.score" :total="item.total" :label="t('game.hud.pips', { filled: item.score, total: item.total })" />
			</div>
		</div>

		<div v-if="outcome === 'coop'" class="mt-6 flex flex-col items-center gap-2">
			<p class="font-mono text-sm text-muted">{{ t('game.results.of', { score: coopScore }) }}</p>
			<FxStamp :label="t(`game.results.ranks.${Math.max(0, coopScore - 1)}`)" color="primary" :tilt="6" />
		</div>

		<UButton ref="lobby" class="mt-8" icon="i-lucide-arrow-left" :label="t('game.results.lobby')" @click="$emit('dismiss')" />

		<div v-if="!calm" class="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
			<motion.span
				v-for="(scrap, i) in scraps"
				:key="i"
				:data-team="scrap.team"
				class="paper absolute top-0 h-3 w-2 ring-1 ring-(--team)"
				:style="{ left: `${scrap.left}%` }"
				:initial="{ y: '-1rem', rotate: 0, opacity: 1 }"
				:animate="{ y: '48rem', rotate: scrap.spin, opacity: 0.8 }"
				:transition="{ ...fall, delay: scrap.delay }"
			/>
		</div>
	</motion.section>
</template>
