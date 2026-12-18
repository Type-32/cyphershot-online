<script setup lang="ts">
import { motion } from 'motion-v'
import { coordinateLabel, roles, type Lane, type Mode, type Shot } from '#shared/game'
import type { Player } from '#shared/rooms'

const props = defineProps<{ history: Shot[], mode: Mode, seat: number, players: Player[] }>()
const { t } = useI18n()

const name = (seat: number) => props.players.find(p => p.seat === seat)?.username ?? t(`seats.${props.mode}.${seat}`)

/** One clipboard sheet per guesser, so every row says whose guess it is. Mine, or my team's, comes first. */
const sheets = computed(() => {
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
	<div class="space-y-5">
		<section v-for="sheet in sheets" :key="sheet.lane" :data-team="sheet.team" class="relative rounded-sm bg-accented p-1.5 pt-4 shadow-lg" :aria-label="sheet.title">
			<span class="absolute -top-1.5 left-1/2 h-5 w-16 -translate-x-1/2 rounded-sm bg-elevated ring-1 ring-default" aria-hidden="true" />
			<div class="paper border-l-2 border-(--team) px-3 pt-3 pb-2">
				<h2 class="flex items-center gap-2 font-brand text-sm uppercase tracking-[0.15em]">
					<UIcon name="i-lucide-pencil" class="size-3.5 shrink-0 text-muted" />
					<span class="min-w-0 truncate">{{ sheet.title }}</span>
				</h2>
				<p class="mb-1 text-xs text-muted">
					{{ sheet.note }}<template v-if="mode === 'classic' && sheet.own"> · {{ t('game.record.yourTeam') }}</template>
				</p>
				<p v-if="!sheet.shots.length" class="ruled font-hand text-xl text-dimmed">{{ t('game.record.empty') }}</p>
				<ol v-else class="ruled">
					<AnimatePresence :initial="false">
						<motion.li
							v-for="shot in sheet.shots"
							:key="shot.id"
							class="grid h-8 grid-cols-[1.75rem_minmax(0,1fr)_2rem_1.5rem] items-center gap-2 font-hand text-xl"
							:initial="{ x: -12, opacity: 0 }"
							:animate="{ x: 0, opacity: 1 }"
							:transition="spring.pop"
						>
							<span class="font-mono text-xs text-muted">{{ t('game.record.round', { round: shot.round }) }}</span>
							<span class="truncate" :class="{ 'text-muted': shot.clue === null }">{{ shot.clue ?? t('game.record.hidden') }}</span>
							<span class="font-semibold">{{ coordinateLabel(shot.guess) }}</span>
							<motion.span
								class="text-center"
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
			</div>
		</section>
	</div>
</template>

<style scoped>
/* Ruled paper: one line under every 2rem row. */
.ruled {
	min-height: 2rem;
	line-height: 2rem;
	background-image: repeating-linear-gradient(transparent 0 calc(2rem - 1px), var(--ui-border) calc(2rem - 1px) 2rem);
}
</style>
