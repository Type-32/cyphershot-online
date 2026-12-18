<script setup lang="ts">
import { motion } from 'motion-v'

/** A paper clue slip: slides in, lies face down while `sealed`, then flips and its text decrypts. */
defineProps<{
	caption: string
	clue: string | null
	/** Sent but not readable yet (Co-op: until both clues are locked). */
	sealed?: boolean
	/** Shown while no clue exists yet. */
	waiting?: string
}>()
const { t } = useI18n()
</script>

<template>
	<motion.div
		class="dossier w-full max-w-sm p-3"
		:initial="{ x: -96, rotate: -6, opacity: 0 }"
		:animate="{ x: 0, rotate: -1, opacity: 1 }"
		:exit="{ opacity: 0, y: 12 }"
		:transition="spring.pop"
	>
		<p class="font-mono text-xs uppercase tracking-widest text-muted">{{ caption }}</p>
		<!-- Flip in two halves (out to 90°, in from -90°) so no back face is ever rendered. -->
		<div class="min-h-8 [perspective:700px]">
			<AnimatePresence mode="wait" :initial="false">
				<motion.p
					v-if="sealed"
					key="sealed"
					class="flex items-center font-brand text-sm uppercase tracking-[0.3em] text-muted"
					:initial="{ rotateY: -90 }"
					:animate="{ rotateY: 0 }"
					:exit="{ rotateY: 90 }"
					:transition="{ duration: beat.touch / 1000 }"
				>
					<UIcon name="i-lucide-lock" class="me-2" /> {{ t('game.clue.sealed') }}
				</motion.p>
				<motion.p
					v-else
					key="open"
					class="text-xl"
					:initial="{ rotateY: -90 }"
					:animate="{ rotateY: 0 }"
					:exit="{ rotateY: 90 }"
					:transition="{ duration: beat.touch / 1000 }"
				>
					<FxScramble v-if="clue" :text="clue" class="font-brand!" />
					<span v-else class="animate-breathe text-sm text-muted">{{ waiting }}</span>
				</motion.p>
			</AnimatePresence>
		</div>
	</motion.div>
</template>
