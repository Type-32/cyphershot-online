<script setup lang="ts">
import { coordinateLabel, roles, type Shot } from '#shared/game'
import type { BoardView, Player } from '#shared/rooms'

const props = defineProps<{ board: BoardView, players: Player[], seat: number, gameId: string, rounds: number }>()
defineEmits<{ dismiss: [] }>()

const { t } = useI18n()
const lobby = useTemplateRef('lobby')

const mode = computed(() => props.board.mode)
const outcome = computed(() => props.board.outcome)
const coopScore = computed(() => 'coop' in props.board.score ? props.board.score.coop : 0)
const name = (seat: number) => props.players.find(p => p.seat === seat)?.username ?? t(`seats.${mode.value}.${seat}`)

// Co-op is judged by its shared score; Classic by who won.
const grade = computed(() => {
	if (outcome.value !== 'coop') return outcome.value === 'draw' ? 'draw' : 'win'
	// Thresholds as shares of the targets, so they hold for any number of rounds.
	const share = coopScore.value / targets.value
	return share === 1 ? 'perfect' : share >= 2 / 3 ? 'strong' : share >= 1 / 3 ? 'fair' : 'poor'
})
/** The paper reports one result to everybody; the sound is the viewer's own. */
const sound = computed(() => {
	if (grade.value === 'win') return seatTeam(mode.value, props.seat) === outcome.value ? 'win' : 'lose'
	return ({ perfect: 'win', strong: 'win', fair: 'draw', draw: 'draw', poor: 'lose' } as const)[grade.value]
})
/** Co-op targets in the match: two per round. */
const targets = computed(() => 2 * props.rounds)
/** Rank stamp, Rookie to Legend, scaled to the share of targets found. */
const rank = computed(() => Math.min(5, Math.max(0, Math.ceil(coopScore.value / targets.value * 6) - 1)))
const picture = computed(() => ({
	perfect: 'crowd', win: 'crowd', strong: 'bombers', fair: 'bombers', poor: 'aerial', draw: 'aerial',
} as const)[grade.value])

const headline = computed(() => grade.value === 'win'
	? t('game.paper.headline.win', { team: t(`teams.${outcome.value}`) })
	: t(`game.paper.headline.${grade.value}`))
const deck = computed(() => {
	if (outcome.value === 'coop') {
		const agents = roles.coop.map((_, seat) => name(seat)).join(t('game.paper.and'))
		return t('game.paper.deck.coop', { agents, score: coopScore.value, total: targets.value })
	}
	const score = props.board.score as { red: number, blue: number }
	return t('game.paper.deck.classic', { red: score.red, blue: score.blue, rounds: props.board.round })
})

/** The correspondent's report: one paragraph per round, one sentence per shot. */
const report = computed(() => {
	const rounds = new Map<number, Shot[]>()
	for (const shot of props.board.history) rounds.set(shot.round, [...rounds.get(shot.round) ?? [], shot])
	return [...rounds].map(([round, shots]) => ({
		round,
		lines: shots.map((shot) => {
			const guesser = roles[mode.value].findIndex(role => role.guess === shot.lane)
			const params = { name: name(guesser), coordinate: coordinateLabel(shot.guess), clue: shot.clue ?? '' }
			return t(`game.paper.shot.${shot.hit ? 'hit' : 'miss'}${shot.clue ? '' : 'Plain'}`, params)
		}),
	}))
})

const teams = computed(() => {
	const score = props.board.score
	return 'coop' in score
		? [{ team: 'coop' as const, score: score.coop, total: targets.value }]
		: (['red', 'blue'] as const).map(team => ({ team, score: score[team], total: Math.max(props.rounds, props.board.round) }))
})

onMounted(() => lobby.value?.$el?.focus())
</script>

<template>
	<GameNewspaper
		:headline="headline"
		:deck="deck"
		:image="`/media/img/${picture}.jpg`"
		:caption="t(`game.paper.caption.${picture}`)"
		:sound="sound"
	>
		<p class="mb-2 font-bold uppercase tracking-widest text-xs">{{ t('game.paper.byline') }}</p>
		<div class="sm:columns-2 sm:gap-5">
			<p v-for="item in report" :key="item.round" class="mb-2 break-inside-avoid">
				<span class="font-bold">{{ item.round > rounds ? t('game.round.tiebreak') : t('game.paper.round', { round: item.round }) }}.</span>
				{{ item.lines.join(' ') }}
			</p>
		</div>

		<template #aside>
			<p class="text-center font-news text-xs font-bold uppercase tracking-widest">{{ t('game.paper.tally') }}</p>
			<div class="mt-2 flex justify-center gap-6 sm:flex-col sm:items-center sm:gap-3">
				<div v-for="item in teams" :key="item.team" :data-team="item.team" class="flex flex-col items-center gap-1">
					<!-- Classic teams keep their colour; Co-op's amber is too faint on newsprint. -->
					<span class="font-brand text-xs uppercase tracking-[0.2em]" :class="{ 'text-(--team)': item.team !== 'coop' }">{{ t(`teams.${item.team}`) }}</span>
					<span class="font-news text-5xl font-bold tabular-nums">{{ item.score }}</span>
					<GameScorePips :filled="item.score" :total="item.total" :label="t('game.hud.pips', { filled: item.score, total: item.total })" />
				</div>
			</div>
			<div v-if="outcome === 'coop'" class="mt-4 flex flex-col items-center gap-1 text-center">
				<p class="font-news text-xs uppercase tracking-widest">{{ t('game.paper.citation') }}</p>
				<FxStamp :label="t(`game.results.ranks.${rank}`)" color="ink" :tilt="6" />
			</div>
		</template>

		<template #after>
			<GameFeedback :game-id="gameId" />
		</template>

		<template #footer>
			<UButton ref="lobby" icon="i-lucide-arrow-left" :label="t('game.results.lobby')" @click="$emit('dismiss')" />
		</template>
	</GameNewspaper>
</template>
