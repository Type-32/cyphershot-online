<script setup lang="ts">
import { motion } from 'motion-v'
import type { ErrorCode } from '#shared/errors'
import { isRowLetter, rowLetters } from '#shared/game'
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
	/** This match's clue limits; `grid` decides which lone letters name a row. */
	limits: { words: number, length: number, grid: number }
	/** How long the sending sequence lasts. */
	sendMs: number
}>()
const emit = defineEmits<{ send: [string], retry: [], transmitted: [] }>()

const { t } = useI18n()
const feedback = useFeedback()
const calm = useCalm()
const text = ref('')
/** Kept so the face-down slip has something to flip to before the server releases it. */
const sent = ref('')
const nudging = ref(false)
/** The sending ceremony is playing; a refusal cuts it short. */
const transmitting = ref(false)
const input = useTemplateRef('input')

// Enigma lampboard: each typed letter lights its cipher lamp for a moment.
const lampRows = ['QWERTZUIO', 'ASDFGHJK', 'PYXCVBNML']
const lamp = ref<string | null>(null)
let lampTimer: ReturnType<typeof setTimeout> | undefined

const endpoints = computed(() => [...props.axes.x, ...props.axes.y])
const wordPattern = /\p{L}[\p{L}\p{M}]*/gu
// Mirrors the server's clue rules: the word limit, no digits, no scale word, no lone row letter.
const tokens = computed(() => text.value.normalize('NFKC').trim().split(/\s+/).filter(Boolean).map((raw) => {
	const lower = raw.toLowerCase()
	const parts = lower.match(wordPattern) ?? []
	const letters = lower.replace(/[^\p{L}\p{M}]/gu, '')
	const axis = endpoints.value.find(word => [letters, ...parts].includes(word.toLowerCase())) ?? null
	const bad = /\p{N}/u.test(raw) || !!axis || parts.some(part => isRowLetter(part, props.limits.grid))
	return { raw, bad, axis }
}))
const words = computed(() => text.value.normalize('NFKC').match(wordPattern)?.length ?? 0)
const struck = computed(() => tokens.value.some(token => token.bad))
const flagged = computed(() => tokens.value.flatMap(token => token.axis ? [token.axis] : []))
const valid = computed(() => words.value >= 1 && words.value <= props.limits.words && text.value.trim().length <= props.limits.length && !struck.value)

watch(text, (now, before) => {
	if (now.length <= before.length) return
	feedback('type')
	const letters = cipherLetters(now)
	const last = cipherLetters(now.slice(before.length)).at(-1)
	if (!last) return
	lamp.value = encipher(last, letters.length - 1)
	clearTimeout(lampTimer)
	lampTimer = setTimeout(() => lamp.value = null, 220)
})
// The margin bell rings as the last allowed word begins.
watch(words, (now, before) => {
	if (now === props.limits.words && before < props.limits.words) feedback('bell')
})
watch(() => words.value > props.limits.words, (over) => {
	if (over) nudging.value = true
})
watch(() => props.code, (code) => {
	if (!code) return
	nudging.value = true
	transmitting.value = false
})
watch(() => props.open, (open) => {
	if (!open && props.phase && props.phase !== 'clue') text.value = ''
	else if (open) {
		// A fresh sheet rolls into the carriage.
		feedback('carriage')
		nextTick(focus)
	}
})
onBeforeUnmount(() => clearTimeout(lampTimer))

function send() {
	if (!valid.value || props.pending || props.locked) {
		nudging.value = true
		return
	}
	sent.value = text.value.trim()
	transmitting.value = !calm.value
	emit('send', sent.value)
	if (!calm.value) return
	feedback('tear')
	emit('transmitted')
}

function transmitted() {
	transmitting.value = false
	emit('transmitted')
}

function focus() {
	input.value?.inputRef?.focus()
}
defineExpose({ focus })
</script>

<template>
	<section class="space-y-3" :aria-label="t('game.clue.title')">
		<h2 class="font-brand text-sm uppercase tracking-[0.2em] text-muted">{{ t('game.clue.title') }}</h2>

		<GameTransmission v-if="transmitting" :text="sent" :budget="sendMs" @done="transmitted" />

		<motion.div
			v-else-if="pending || holding"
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
			<!-- Newspaper clipping: the censor's list of words that may not be sent. -->
			<div class="newsprint -rotate-1 px-3 py-2 shadow-md ring-1 ring-black/15" :aria-label="t('game.clue.scaleWords')" role="group">
				<p class="border-b-2 border-double border-current pb-0.5 text-center font-masthead text-xl leading-none" aria-hidden="true">{{ t('game.desk.paper') }}</p>
				<p class="mt-1 text-center font-news text-[0.65rem] font-bold uppercase tracking-widest">{{ t('game.desk.notice') }}</p>
				<p class="mt-1 flex flex-wrap justify-center gap-x-2 gap-y-0.5 font-news text-sm">
					<span class="sr-only">{{ t('game.clue.avoid') }}</span>
					<span
						v-for="word in endpoints"
						:key="word"
						class="uppercase"
						:class="{ 'text-error line-through decoration-2': flagged.includes(word), 'animate-nudge': flagged.includes(word) && nudging }"
					>{{ word }}</span>
				</p>
			</div>

			<!-- Typewriter: a sheet in the carriage over an Enigma lampboard. -->
			<div class="space-y-2 rounded-md bg-accented p-2 ring-1 ring-default">
				<div class="h-2 rounded-full bg-inverted/25" aria-hidden="true" />
				<div class="paper rounded-sm px-1 focus-within:ring-2 focus-within:ring-primary" :class="{ 'animate-nudge': nudging, 'animate-breathe': warn && !nudging }" @animationend="nudging = false">
					<UInput
						ref="input"
						v-model="text"
						variant="none"
						:maxlength="limits.length"
						:placeholder="t('game.clue.placeholder', { count: limits.words }, limits.words)"
						:aria-label="t('game.clue.label', { count: limits.words })"
						:aria-invalid="struck || words > limits.words"
						:disabled="locked"
						size="xl"
						class="w-full"
						:ui="{ base: 'font-brand text-lg' }"
						autocomplete="off"
					/>
				</div>
				<div class="space-y-1 py-1" aria-hidden="true">
					<div v-for="row in lampRows" :key="row" class="flex justify-center gap-1">
						<span
							v-for="letter in row"
							:key="letter"
							class="flex size-5 items-center justify-center rounded-full font-mono text-[0.6rem] transition-[background-color,color,box-shadow] duration-150"
							:class="lamp === letter ? 'bg-primary text-inverted shadow-[0_0_10px_var(--ui-primary)]' : 'bg-default text-dimmed ring-1 ring-default'"
						>{{ letter }}</span>
					</div>
				</div>
			</div>
			<p v-if="struck" class="flex flex-wrap gap-1.5 font-brand" aria-hidden="true">
				<span v-for="(token, i) in tokens" :key="i" :class="{ 'text-error line-through decoration-2': token.bad }">{{ token.raw }}</span>
			</p>
			<div class="flex items-center justify-between gap-3">
				<span class="flex items-center gap-2 font-mono text-xs" :class="words > limits.words ? 'text-error' : 'text-muted'" aria-live="polite">
					<span class="flex gap-1" aria-hidden="true">
						<span v-for="i in limits.words" :key="i" class="relative size-2 rounded-full ring-1 ring-current">
							<motion.span v-if="i <= words" class="absolute inset-0 rounded-full bg-current" :initial="{ scale: 0 }" :animate="{ scale: 1 }" :transition="spring.pop" />
						</span>
					</span>
					{{ t('game.clue.count', { count: words, max: limits.words }, words) }}
				</span>
				<UButton type="submit" icon="i-lucide-radio-tower" :label="t('game.clue.send')" :disabled="locked || !valid">
					<template #trailing>
						<UKbd value="enter" class="max-sm:hidden" />
					</template>
				</UButton>
			</div>
			<p v-if="struck" class="text-xs text-error">{{ t('game.clue.rules', { last: rowLetters[limits.grid - 1] }) }}</p>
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
