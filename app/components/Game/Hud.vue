<script setup lang="ts">
import { motion } from 'motion-v'
import { seatCount, type Lane } from '#shared/game'
import type { MatchView, RoomView } from '#shared/rooms'

type Playing = Extract<MatchView, { board: unknown }>

const props = defineProps<{
	view: Playing
	members: RoomView['members']
	/** Seats that owe an action right now. */
	owes: number[]
	/** Seats the shown pause is waiting for. */
	missing: number[]
	/** Seats that just came back from a pause. */
	returned: number[]
	/** Seat whose chip holds a freshly sent clue slip. */
	slipAt: number | null
}>()
defineEmits<{ quit: [] }>()

const { t } = useI18n()
const board = computed(() => props.view.board)
const mode = computed(() => board.value.mode)
const seats = computed(() => Array.from({ length: seatCount(mode.value) }, (_, seat) => {
	const member = props.members.find(m => m.seat === seat)
	const player = props.view.players.find(p => p.seat === seat)
	return {
		seat,
		name: player?.username ?? member?.username ?? '—',
		role: t(`seats.${mode.value}.${seat}`),
		team: seatTeam(mode.value, seat),
		online: member?.online ?? false,
		me: seat === props.view.seat,
	}
}))

const rounds = computed(() => props.view.config.rounds)
const pips = computed(() => Math.max(rounds.value, board.value.round))
const teams = computed(() => {
	const score = board.value.score
	if ('coop' in score) return [{ team: 'coop' as const, score: score.coop, total: 2 * rounds.value, phase: null }]
	return (['red', 'blue'] as const).map((team, lane) => {
		const phase = board.value.attempts.find(a => a.lane === (lane as Lane))?.phase
		return { team, score: score[team], total: pips.value, phase: phase && board.value.phase === 'play' ? publicPhase[phase] : null }
	})
})
const publicPhase = { clue: 'writing', locked: 'aiming', aiming: 'aiming', resolved: 'done' } as const

const roundLabel = computed(() => {
	const round = board.value.round
	if (board.value.phase === 'setup') return t('game.round.setup')
	return round > rounds.value ? t('game.round.tiebreak') : t('game.round.of', { round, total: rounds.value })
})
</script>

<template>
	<aside class="flex flex-col gap-4" :aria-label="t('game.hud.label')">
		<div class="dossier space-y-3 p-3">
			<div class="flex flex-wrap gap-x-6 gap-y-2">
				<div v-for="item in teams" :key="item.team" :data-team="item.team" class="flex min-w-0 flex-col gap-1">
					<div class="flex items-baseline gap-2">
						<span class="font-brand text-sm uppercase tracking-widest text-(--team)">{{ t(`teams.${item.team}`) }}</span>
						<span class="relative inline-flex h-7 overflow-hidden font-mono text-2xl tabular-nums">
							<AnimatePresence mode="popLayout" :initial="false">
								<motion.span :key="item.score" :initial="{ y: '-100%', opacity: 0 }" :animate="{ y: 0, opacity: 1 }" :exit="{ y: '100%', opacity: 0 }" :transition="spring.snap">
									{{ item.score }}
								</motion.span>
							</AnimatePresence>
						</span>
					</div>
					<GameScorePips :filled="item.score" :total="item.total" :label="t('game.hud.pips', { filled: item.score, total: item.total })" />
					<span v-if="item.phase" class="font-mono text-xs uppercase text-muted">{{ t(`game.phase.${item.phase}`) }}</span>
				</div>
			</div>
			<div class="[perspective:600px]">
				<AnimatePresence mode="wait" :initial="false">
					<motion.p
						:key="roundLabel"
						class="inline-block origin-top bg-accented px-2 py-0.5 font-brand text-sm uppercase tracking-[0.2em]"
						:initial="{ rotateX: -90, opacity: 0 }"
						:animate="{ rotateX: 0, opacity: 1 }"
						:exit="{ rotateX: 90, opacity: 0 }"
						:transition="spring.snap"
					>
						{{ roundLabel }}
					</motion.p>
				</AnimatePresence>
			</div>
		</div>

		<ul class="grid grid-cols-2 gap-2 lg:grid-cols-1">
			<li v-for="chip in seats" :key="chip.seat">
				<motion.div
					:layout-id="`seat-${chip.seat}`"
					:data-team="chip.team"
					class="paper relative flex items-center gap-2 rounded-sm border-l-4 border-(--team) px-2 py-1.5 transition-opacity"
					:class="{ 'opacity-50': !chip.online && !missing.includes(chip.seat), 'animate-blink': missing.includes(chip.seat), 'ring-1 ring-primary': chip.me }"
				>
					<span class="size-2 shrink-0 rounded-full" :class="chip.online ? 'bg-success' : 'animate-blink bg-error'" />
					<span class="sr-only">{{ chip.online ? t('game.hud.online') : t('game.hud.offline') }}</span>
					<div class="min-w-0 flex-1">
						<p class="truncate text-sm">
							{{ chip.name }}<span v-if="chip.me" class="text-muted"> · {{ t('game.hud.you') }}</span>
						</p>
						<p class="truncate text-xs text-(--team)">{{ chip.role }}</p>
					</div>
					<svg v-if="board.phase === 'setup' && board.accepted.includes(chip.seat)" viewBox="0 0 16 16" class="size-4 shrink-0 text-success" role="img" :aria-label="t('game.hud.accepted')">
						<motion.path d="M3 8.5 6.5 12 13 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" :initial="{ pathLength: 0 }" :animate="{ pathLength: 1 }" :transition="spring.snap" />
					</svg>
					<span v-else-if="owes.includes(chip.seat)" class="flex shrink-0 gap-0.5" role="img" :aria-label="t('game.hud.thinking')">
						<span v-for="dot in 3" :key="dot" class="size-1 animate-breathe rounded-full bg-current" :style="{ animationDelay: `${dot * 200}ms` }" />
					</span>
					<motion.span v-if="slipAt === chip.seat" layout-id="clue-slip" class="paper h-3 w-5 shrink-0 rounded-[1px] ring-1 ring-default" :transition="spring.drift" />
					<AnimatePresence>
						<FxStamp v-if="returned.includes(chip.seat)" :label="t('game.pause.backOnline')" color="success" class="absolute inset-x-0 top-1 mx-auto w-fit text-xs!" />
					</AnimatePresence>
				</motion.div>
			</li>
		</ul>

		<div class="flex items-center gap-2">
			<FeedbackSettings />
			<UButton v-if="view.status === 'playing'" icon="i-lucide-door-open" color="neutral" variant="ghost" :label="t('game.quit.open')" @click="$emit('quit')" />
		</div>
	</aside>
</template>
