<script setup lang="ts">
import { motion } from 'motion-v'
import { coordinateLabel, type Mode, type Shot } from '#shared/game'

defineProps<{ history: Shot[], mode: Mode }>()
const { t } = useI18n()
</script>

<template>
	<section class="dossier p-3" :aria-label="t('game.record.title')">
		<h2 class="mb-2 font-brand text-sm uppercase tracking-[0.2em] text-muted">{{ t('game.record.title') }}</h2>
		<p v-if="!history.length" class="text-sm text-muted">{{ t('game.record.empty') }}</p>
		<ol v-else class="space-y-1">
			<AnimatePresence :initial="false">
				<motion.li
					v-for="shot in history"
					:key="shot.id"
					:data-team="mode === 'coop' ? 'coop' : shot.lane ? 'blue' : 'red'"
					class="grid grid-cols-[2rem_minmax(0,1fr)_2.5rem_1.5rem] items-center gap-2 border-l-2 border-(--team) py-1 pl-2 text-sm"
					:initial="{ y: -24, rotate: -4, scale: 0.9, opacity: 0 }"
					:animate="{ y: 0, rotate: 0, scale: 1, opacity: 1 }"
					:transition="spring.pop"
				>
					<span class="font-mono text-xs text-muted">{{ t('game.record.round', { round: shot.round }) }}</span>
					<span class="truncate" :class="shot.clue === null ? 'text-muted' : 'font-brand'">
						<span v-if="mode === 'classic'" class="sr-only">{{ t(`teams.${shot.lane ? 'blue' : 'red'}`) }}: </span>
						{{ shot.clue ?? t('game.record.hidden') }}
					</span>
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
</template>
