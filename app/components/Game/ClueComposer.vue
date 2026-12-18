<script setup lang="ts">
import { motion } from 'motion-v'
import type { ErrorCode } from '#shared/errors'
import type { BoardView } from '#shared/rooms'

const props = defineProps<{
	axes: BoardView['axes']
	/** The server accepts a clue from me now. */
	open: boolean
	/** Public phase of the lane I give clues for. */
	phase?: BoardView['attempts'][number]['phase']
	/** My sent clue once the server releases it. */
	clue: string | null
	pending: boolean
	code: ErrorCode | null
	canRetry: boolean
	locked: boolean
	warn: boolean
	/** The sent slip is flying to a seat chip that shares its layout id. */
	holding?: boolean
}>()
const emit = defineEmits<{ send: [string], retry: [] }>()

const { t } = useI18n()
const feedback = useFeedback()
const text = ref('')
/** Kept so the face-down slip has something to flip to before the server releases it. */
const sent = ref('')
const nudging = ref(false)
/** Folded from send until the slip has landed or bounced back. */
const folded = ref(false)
const input = useTemplateRef('input')

const endpoints = computed(() => [...props.axes.x, ...props.axes.y])
const wordPattern = /\p{L}[\p{L}\p{M}]*/gu
// Mirrors the server's clue rules: 1–3 words, no digits, no scale word, no lone A–F.
const tokens = computed(() => text.value.normalize('NFKC').trim().split(/\s+/).filter(Boolean).map((raw) => {
	const lower = raw.toLowerCase()
	const parts = lower.match(wordPattern) ?? []
	const letters = lower.replace(/[^\p{L}\p{M}]/gu, '')
	const axis = endpoints.value.find(word => [letters, ...parts].includes(word.toLowerCase())) ?? null
	const bad = /\p{N}/u.test(raw) || !!axis || parts.some(part => /^[a-f]$/.test(part))
	return { raw, bad, axis }
}))
const words = computed(() => text.value.normalize('NFKC').match(wordPattern)?.length ?? 0)
const struck = computed(() => tokens.value.some(token => token.bad))
const flagged = computed(() => tokens.value.flatMap(token => token.axis ? [token.axis] : []))
const valid = computed(() => words.value >= 1 && words.value <= 3 && text.value.trim().length <= 80 && !struck.value)

watch(text, (now, before) => {
	if (now.length > before.length) feedback('key')
})
watch(() => words.value > 3, (over) => {
	if (over) nudging.value = true
})
watch(() => props.code, (code) => {
	if (code) nudging.value = true
})
watch(() => [props.code, props.open, props.holding] as const, ([code, open, holding]) => {
	if (code || (!open && !holding)) folded.value = false
})
watch(() => props.open, (open) => {
	if (!open && props.phase && props.phase !== 'clue') text.value = ''
	else if (open) nextTick(focus)
})

function send() {
	if (!valid.value || props.pending || props.locked) {
		nudging.value = true
		return
	}
	sent.value = text.value.trim()
	folded.value = true
	feedback('slide')
	emit('send', sent.value)
}

function focus() {
	input.value?.inputRef?.focus()
}
defineExpose({ focus })
</script>

<template>
	<section class="space-y-3" :aria-label="t('game.clue.title')">
		<h2 class="font-brand text-sm uppercase tracking-[0.2em] text-muted">{{ t('game.clue.title') }}</h2>

		<motion.div
			v-if="pending || folded"
			layout-id="clue-slip"
			class="paper animate-breathe origin-top rounded-sm p-3 font-brand text-lg ring-1 ring-default"
			:initial="{ scaleY: 1 }"
			:animate="{ scaleY: 0.55, rotate: -3 }"
			:transition="spring.snap"
			role="status"
		>
			{{ sent }}
			<span class="sr-only">{{ t('game.clue.sending') }}</span>
		</motion.div>

		<motion.form
			v-else-if="open"
			class="dossier origin-top space-y-2 p-3"
			:initial="{ scaleY: 0.55, opacity: 0 }"
			:animate="{ scaleY: 1, opacity: 1 }"
			:transition="spring.pop"
			@submit.prevent="send"
		>
			<p class="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted" :aria-label="t('game.clue.scaleWords')">
				<span>{{ t('game.clue.avoid') }}</span>
				<span
					v-for="word in endpoints"
					:key="word"
					class="font-mono uppercase"
					:class="{ 'text-error line-through': flagged.includes(word), 'animate-nudge': flagged.includes(word) && nudging }"
				>{{ word }}</span>
			</p>
			<UInput
				ref="input"
				v-model="text"
				:maxlength="80"
				:placeholder="t('game.clue.placeholder')"
				:aria-label="t('game.clue.label')"
				:aria-invalid="struck || words > 3"
				:disabled="locked"
				size="xl"
				class="w-full"
				:class="{ 'animate-nudge': nudging, 'animate-breathe': warn && !nudging }"
				:ui="{ base: 'font-brand text-lg' }"
				autocomplete="off"
				@animationend="nudging = false"
			/>
			<p v-if="struck" class="flex flex-wrap gap-1.5 font-brand" aria-hidden="true">
				<span v-for="(token, i) in tokens" :key="i" :class="{ 'text-error line-through decoration-2': token.bad }">{{ token.raw }}</span>
			</p>
			<div class="flex items-center justify-between gap-3">
				<span class="flex items-center gap-2 font-mono text-xs" :class="words > 3 ? 'text-error' : 'text-muted'" aria-live="polite">
					<span class="flex gap-1" aria-hidden="true">
						<span v-for="i in 3" :key="i" class="relative size-2 rounded-full ring-1 ring-current">
							<motion.span v-if="i <= words" class="absolute inset-0 rounded-full bg-current" :initial="{ scale: 0 }" :animate="{ scale: 1 }" :transition="spring.pop" />
						</span>
					</span>
					{{ t('game.clue.count', { count: words }, words) }}
				</span>
				<UButton type="submit" icon="i-lucide-send" :label="t('game.clue.send')" :disabled="locked || !valid">
					<template #trailing>
						<UKbd value="enter" class="max-sm:hidden" />
					</template>
				</UButton>
			</div>
			<p v-if="struck" class="text-xs text-error">{{ t('game.clue.rules') }}</p>
			<p v-if="code" role="alert" class="flex flex-wrap items-center gap-2 text-xs text-error">
				{{ t(`errors.${code}`) }}
				<UButton v-if="canRetry" size="xs" variant="link" color="error" :label="t('common.retry')" @click="emit('retry')" />
			</p>
		</motion.form>

		<GameClueSlip
			v-else-if="phase && phase !== 'clue'"
			:caption="t('game.clue.sent')"
			:clue="clue ?? (sent || null)"
			:sealed="phase === 'locked'"
		/>

		<p v-else class="animate-breathe text-sm text-muted">{{ t('game.clue.idle') }}</p>
	</section>
</template>
