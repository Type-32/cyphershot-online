<script setup lang="ts">
import { motion } from 'motion-v'
import { seatCount, type Mode } from '#shared/game'
import type { MatchView } from '#shared/rooms'

type Pause = NonNullable<Extract<MatchView, { board: unknown }>['pause']>

const props = defineProps<{ pause: Pause, seat: number, mode: Mode, players: MatchView['players'], serverNow: number, window: number }>()

// A missing seat has this match's reconnect window, from the moment of loss, before the match is abandoned.
const lossWindow = computed(() => props.window)
const { t } = useI18n()
const back = useTemplateRef('back')

const deadline = computed(() => Math.min(...props.pause.missing.map(m => m.deadline)))
const left = computed(() => Math.max(0, deadline.value - props.serverNow))
const names = computed(() => props.pause.missing.map(m => props.players.find(p => p.seat === m.seat)?.username ?? t(`seats.${props.mode}.${m.seat}`)).join(', '))
const me = computed(() => props.pause.missing.find(m => m.seat === props.seat))
const voted = computed(() => props.pause.votes.includes(props.seat))
const voters = computed(() => seatCount(props.mode) - props.pause.missing.length)

onMounted(() => back.value?.focus())
</script>

<template>
	<motion.div
		class="space-y-3"
		:initial="{ y: -48, opacity: 0 }"
		:animate="{ y: 0, opacity: 1 }"
		:exit="{ y: -48, opacity: 0 }"
		:transition="spring.pop"
	>
		<div class="paper flex flex-wrap items-center gap-4 border-y-2 border-error px-4 py-3">
			<GameCountdownRing :left="left" :total="lossWindow" :label="t('game.pause.ring', { seconds: Math.ceil(left / 1000) })" />
			<div class="min-w-0 flex-1">
				<p class="font-brand text-xl uppercase tracking-[0.3em] text-error">{{ t('game.pause.title') }}</p>
				<p class="text-sm text-muted">{{ t('game.pause.waiting', { names }) }}</p>
			</div>
			<div v-if="!me" class="flex items-center gap-3">
				<div class="relative grid min-h-10 min-w-24 place-items-center">
					<AnimatePresence>
						<motion.div v-if="pause.votes.length" :key="pause.votes.length" :exit="{ rotate: 24, x: 32, y: -24, opacity: 0 }" :transition="spring.snap">
							<FxStamp :label="t('game.pause.tally', { n: pause.votes.length, m: voters })" color="error" />
						</motion.div>
					</AnimatePresence>
				</div>
				<GameAction
					command="abandon-vote"
					:body="{ pauseId: pause.id, vote: !voted }"
					:icon="voted ? 'i-lucide-undo-2' : 'i-lucide-flag-off'"
					:color="voted ? 'neutral' : 'error'"
					variant="outline"
					:label="voted ? t('game.pause.withdraw') : t('game.pause.vote')"
				/>
			</div>
		</div>

		<div v-if="me?.reason === 'inactive'" class="dossier flex flex-col items-center gap-3 p-6 text-center">
			<p class="font-brand text-2xl uppercase tracking-[0.2em]">{{ t('game.pause.stillThere') }}</p>
			<p class="text-sm text-muted">{{ t('game.pause.stillThereHint') }}</p>
			<GameAction ref="back" command="return" :body="{ pauseId: pause.id }" icon="i-lucide-hand" :label="t('game.pause.back')" block pulse />
		</div>
	</motion.div>
</template>
