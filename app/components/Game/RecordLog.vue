<script setup lang="ts">
import { motion } from 'motion-v'
import { coordinateLabel, roles, type Lane, type Mode, type Shot } from '#shared/game'
import type { Player } from '#shared/rooms'

const props = defineProps<{ history: Shot[], mode: Mode, seat: number, players: Player[] }>()
const { t } = useI18n()

const name = (seat: number) => props.players.find(p => p.seat === seat)?.username ?? t(`seats.${props.mode}.${seat}`)

/** One card per guesser, so every row says whose guess it is. Mine, or my team's, comes first. */
const cards = computed(() => {
	const me = seatRole(props.mode, props.seat)
	const mine = me.guess ?? me.clue
	return ([0, 1] as Lane[]).map((lane) => {
		const guesser = roles[props.mode].findIndex(role => role.guess === lane)
		const giver = roles[props.mode].findIndex(role => role.clue === lane)
		const own = lane === mine
		return {
			lane, own,
			team: seatTeam(props.mode, guesser),
			title: props.mode === 'classic' ? t('game.record.team', { team: t(`teams.${seatTeam(props.mode, guesser)}`), name: name(guesser) })
				: own ? t('game.record.mine') : t('game.record.theirs', { name: name(guesser) }),
			note: props.mode === 'coop' && !own ? t('game.record.yourClues') : t('game.record.cluesBy', { name: name(giver) }),
			shots: props.history.filter(shot => shot.lane === lane),
		}
	}).sort((a, b) => Number(b.own) - Number(a.own))
})
</script>

<template>
	<div class="space-y-3">
		<section v-for="card in cards" :key="card.lane" :data-team="card.team" class="dossier border-l-2 border-(--team) p-3" :aria-label="card.title">
			<h2 class="font-brand text-sm uppercase tracking-[0.2em]">{{ card.title }}</h2>
			<p class="mb-2 text-xs text-muted">
				{{ card.note }}<template v-if="mode === 'classic' && card.own"> · {{ t('game.record.yourTeam') }}</template>
			</p>
			<p v-if="!card.shots.length" class="text-sm text-muted">{{ t('game.record.empty') }}</p>
			<ol v-else class="space-y-1">
				<AnimatePresence :initial="false">
					<motion.li
						v-for="shot in card.shots"
						:key="shot.id"
						class="grid grid-cols-[2rem_minmax(0,1fr)_2.5rem_1.5rem] items-center gap-2 py-1 text-sm"
						:initial="{ y: -24, rotate: -4, scale: 0.9, opacity: 0 }"
						:animate="{ y: 0, rotate: 0, scale: 1, opacity: 1 }"
						:transition="spring.pop"
					>
						<span class="font-mono text-xs text-muted">{{ t('game.record.round', { round: shot.round }) }}</span>
						<span class="truncate" :class="shot.clue === null ? 'text-muted' : 'font-brand'">{{ shot.clue ?? t('game.record.hidden') }}</span>
						<span class="font-mono">{{ coordinateLabel(shot.guess) }}</span>
						<motion.span
							class="text-center font-mono text-base"
							:class="shot.hit ? 'text-primary' : 'text-muted'"
							:initial="{ scale: 2.4, opacity: 0 }"
							:animate="{ scale: 1, opacity: 1, transition: { ...spring.slam, delay: beat.commit / 1000 } }"
						>
							<span aria-hidden="true">{{ shot.hit ? '✓' : '×' }}</span>
							<span class="sr-only">{{ shot.hit ? t('game.result.hit') : t('game.result.miss') }}</span>
						</motion.span>
					</motion.li>
				</AnimatePresence>
			</ol>
		</section>
	</div>
</template>
