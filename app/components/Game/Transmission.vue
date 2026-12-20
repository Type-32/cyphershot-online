<script setup lang="ts">
import { motion } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'

/**
 * Sending a clue: the sheet tears off the typewriter, its letters scramble into cipher groups, then each
 * cipher letter leaves as Morse through the telegraph key. Decoration over a request already in flight;
 * a click, Space or Escape skips it.
 */
const props = defineProps<{ text: string, budget: number }>()
const emit = defineEmits<{ done: [] }>()

const { t } = useI18n()
const feedback = useFeedback()
const tone = useTone()

const tearMs = 450
const scrambleMs = 40 // per letter, left to right
const morseBudget = props.budget // ms for the whole Morse stage, however long the clue (a setting)
const unitRange = [24, 48] as const // ms per Morse unit: fast but still separate beeps

const plain = cipherLetters(props.text)
const cipher = plain.map(encipher)
const symbols = cipher.map(letter => morse[letter]!)
// One unit per dit, three per dah, one between symbols, three between letters.
const units = symbols.reduce((sum, code) => sum + [...code].reduce((n, s) => n + (s === '.' ? 2 : 4), 0) + 2, 0)
const unit = Math.min(unitRange[1], Math.max(unitRange[0], morseBudget / units))

const stage = ref<'tear' | 'cipher' | 'morse'>('tear')
const shown = ref(plain)
const sending = ref(-1)
const tape = ref('')
const down = ref(false)
let over = false

const groups = computed(() => Array.from({ length: Math.ceil(shown.value.length / 5) }, (_, g) => shown.value.slice(g * 5, g * 5 + 5).map((char, i) => ({ char, i: g * 5 + i }))))

async function wait(ms: number) {
	if (!over) await promiseTimeout(ms)
}

function finish() {
	if (over) return
	over = true
	down.value = false
	emit('done')
}

async function run() {
	feedback('tear')
	await wait(tearMs)
	stage.value = 'cipher'
	const started = Date.now()
	while (!over && Date.now() - started < 150 + cipher.length * scrambleMs) {
		const elapsed = Date.now() - started
		shown.value = cipher.map((letter, i) => elapsed > 150 + i * scrambleMs ? letter : String.fromCharCode(65 + Math.floor(Math.random() * 26)))
		await wait(40)
	}
	shown.value = cipher
	stage.value = 'morse'
	for (const [i, code] of symbols.entries()) {
		sending.value = i
		for (const symbol of code) {
			if (over) return
			const ms = unit * (symbol === '.' ? 1 : 3)
			down.value = true
			tone(ms)
			tape.value += symbol === '.' ? '·' : '−'
			await wait(ms)
			down.value = false
			await wait(unit)
		}
		tape.value += ' '
		await wait(unit * 2)
	}
	sending.value = cipher.length
	await wait(beat.commit)
	finish()
}

onMounted(run)
onBeforeUnmount(() => over = true)
onKeyStroke([' ', 'Escape'], (event) => {
	if ((event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return
	event.preventDefault()
	finish()
})
</script>

<template>
	<div class="cursor-pointer space-y-3 select-none" role="status" @click="finish">
		<span class="sr-only">{{ t('game.clue.sending') }}</span>
		<motion.div
			class="paper torn mt-2 origin-top-left px-3 pt-3 pb-5 font-brand text-lg ring-1 ring-default"
			:initial="{ y: 0, rotate: 0 }"
			:animate="stage === 'tear' ? { y: [0, -8, -2], rotate: [0, -3, -2] } : { y: -2, rotate: -2 }"
			:transition="{ duration: tearMs / 1000 }"
			aria-hidden="true"
		>
			<p v-if="stage === 'tear'" class="break-words">{{ text }}</p>
			<p v-else class="flex flex-wrap gap-x-3 gap-y-1 font-mono tracking-[0.2em]">
				<span v-for="(group, g) in groups" :key="g">
					<span
						v-for="{ char, i } in group"
						:key="i"
						class="transition-colors duration-150"
						:class="i === sending ? 'text-primary' : i < sending ? 'text-dimmed' : 'text-highlighted'"
					>{{ char }}</span>
				</span>
			</p>
		</motion.div>

		<div class="flex items-end gap-3" aria-hidden="true">
			<!-- Straight telegraph key: the lever dips on every symbol. -->
			<svg viewBox="0 0 80 36" class="w-28 shrink-0 text-muted" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
				<rect x="4" y="28" width="72" height="6" rx="1.5" class="fill-accented" />
				<circle cx="60" cy="27" r="2" :class="down ? 'fill-primary stroke-primary' : 'fill-current'" />
				<g class="origin-[14px_22px] transition-transform duration-[25ms]" :style="{ transform: down ? 'rotate(6deg)' : 'none' }">
					<path d="M12 22 L66 18" stroke-width="3" />
					<rect x="62" y="10" width="12" height="7" rx="3.5" class="fill-elevated" />
				</g>
				<path d="M10 28 L14 22 L18 28" />
			</svg>
			<p class="min-w-0 flex-1 overflow-hidden text-right font-mono text-lg leading-none whitespace-nowrap text-primary [direction:rtl]">
				<span class="[direction:ltr] [unicode-bidi:isolate]">{{ tape }}</span>
			</p>
		</div>
		<p class="text-xs text-muted">{{ t('game.desk.skip') }}</p>
	</div>
</template>

<style scoped>
/* The bottom edge is torn where the sheet came off the platen. */
.torn {
	clip-path: polygon(0 0, 100% 0, 100% 88%, 94% 95%, 88% 89%, 81% 97%, 74% 90%, 66% 96%, 58% 88%, 50% 95%, 42% 89%, 34% 97%, 26% 90%, 18% 96%, 10% 89%, 4% 95%, 0 90%);
}
</style>
