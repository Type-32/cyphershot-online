<script setup lang="ts">
import { promiseTimeout } from '@vueuse/core'
import type { Tool } from '~/utils/seats'

/**
 * The Agent's station: a teleprinter that waits for the clue, prints it as Morse, then as cipher groups,
 * then decrypts it. A clue that is already there on arrival (a refresh) is shown at once. Skippable.
 */
const props = defineProps<{
	caption: string
	clue: string | null
	/** Sent but not readable yet (Co-op: until my own clue is sent too). */
	sealed?: boolean
	tool: Tool
	/** Milliseconds to print the whole Morse tape (a setting). */
	budget: number
}>()
const emit = defineEmits<{ receiving: [boolean] }>()

const { t } = useI18n()
const feedback = useFeedback()
const calm = useCalm()

const morseBudget = props.budget
const decryptMs = 45 // per letter, left to right

const stage = ref<'idle' | 'morse' | 'cipher' | 'clear'>(props.clue ? 'clear' : 'idle')
const tape = ref('')
const shown = ref('')
let run = 0

async function receive(clue: string) {
	const token = ++run
	const wait = (ms: number) => token === run ? promiseTimeout(ms) : Promise.resolve()
	const plain = cipherLetters(clue)
	const cipher = plain.map(encipher)
	const symbols = cipher.map(letter => morse[letter]!)
	const step = morseBudget / symbols.reduce((n, code) => n + code.length + 1, 0)
	emit('receiving', true)
	feedback('teletype')
	stage.value = 'morse'
	tape.value = ''
	for (const code of symbols) {
		for (const symbol of code) {
			if (token !== run) return
			tape.value += symbol === '.' ? '·' : '−'
			await wait(step)
		}
		tape.value += ' '
		await wait(step)
	}
	if (token !== run) return
	stage.value = 'cipher'
	shown.value = cipher.join('')
	await wait(beat.commit)
	// Decrypt: cipher letters give way to the clue as written, left to right.
	const started = Date.now()
	while (token === run && Date.now() - started < 150 + clue.length * decryptMs) {
		const elapsed = Date.now() - started
		shown.value = [...clue].map((char, i) => elapsed > 150 + i * decryptMs || /\s/.test(char) ? char : cipher[i % cipher.length]).join('')
		await wait(40)
	}
	finish()
}

function finish() {
	if (stage.value === 'clear' || stage.value === 'idle') return
	run++
	stage.value = 'clear'
	feedback('tick')
	emit('receiving', false)
}

watch(() => props.clue, (clue, before) => {
	if (!clue) {
		run++
		stage.value = 'idle'
		emit('receiving', false)
	} else if (!before && !calm.value) void receive(clue)
	else stage.value = 'clear'
})
onBeforeUnmount(() => {
	run++
	emit('receiving', false)
})
onKeyStroke([' ', 'Escape'], (event) => {
	if (stage.value !== 'morse' && stage.value !== 'cipher') return
	if ((event.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return
	event.preventDefault()
	finish()
})
</script>

<template>
	<section class="w-full max-w-xl rounded-md bg-accented p-3 ring-1 ring-default" :aria-label="caption" @click="finish">
		<div class="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted">
			<UIcon :name="tool === 'gun' ? 'i-lucide-crosshair' : 'i-lucide-plane'" class="size-4" />
			<span class="min-w-0 flex-1 truncate">{{ t(`game.station.${tool}.name`) }} · {{ caption }}</span>
			<span
				class="size-2.5 rounded-full"
				:class="stage === 'morse' || stage === 'cipher' ? 'animate-blink bg-primary' : clue && !sealed ? 'bg-success' : 'bg-(--ui-text-dimmed)'"
				aria-hidden="true"
			/>
		</div>
		<!-- Teleprinter paper: the tape runs right to left as it prints. -->
		<div class="paper mt-2 flex min-h-14 items-center rounded-sm px-3 py-2" :class="{ 'cursor-pointer': stage === 'morse' || stage === 'cipher' }">
			<p v-if="stage === 'morse'" class="w-full overflow-hidden text-right font-mono text-lg whitespace-nowrap text-primary [direction:rtl]" aria-hidden="true">
				<span class="[direction:ltr] [unicode-bidi:isolate]">{{ tape }}</span>
			</p>
			<p v-else-if="stage === 'cipher'" class="font-mono text-xl tracking-[0.2em]" aria-hidden="true">{{ shown }}</p>
			<p v-else-if="clue && stage === 'clear'" class="font-brand text-2xl break-words">{{ clue }}</p>
			<p v-else-if="sealed" class="flex items-center gap-2 font-brand text-sm uppercase tracking-[0.3em] text-muted">
				<UIcon name="i-lucide-lock" /> {{ t('game.station.sealed') }}
			</p>
			<p v-else class="animate-breathe font-brand text-sm text-muted">{{ t('game.station.awaiting') }}</p>
		</div>
		<p v-if="stage === 'morse' || stage === 'cipher'" class="mt-1 text-xs text-muted" role="status">{{ t('game.station.receiving') }}</p>
	</section>
</template>
