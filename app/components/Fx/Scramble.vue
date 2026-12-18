<script setup lang="ts">
/** Text that decrypts: characters cycle through cipher symbols and settle left to right. */
const props = withDefaults(defineProps<{
	text?: string
	/** Keep scrambling this many characters while the real text is not known yet. */
	placeholder?: number
	/** Milliseconds between settling consecutive characters. */
	stagger?: number
}>(), { text: '', placeholder: 0, stagger: 35 })

const emit = defineEmits<{ settled: [] }>()
const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ#%&*'
const calm = useCalm()
const feedback = useFeedback()
const shown = ref(props.text)
let started = 0

const noise = (length: number) => Array.from({ length }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('')

const { pause, resume } = useIntervalFn(() => {
	if (!props.text) {
		shown.value = noise(props.placeholder)
		return
	}
	const elapsed = Date.now() - started
	shown.value = [...props.text].map((char, i) => /[\s-]/.test(char) || elapsed > 250 + i * props.stagger ? char : noise(1)).join('')
	if (shown.value === props.text) {
		pause()
		feedback('tick')
		emit('settled')
	}
}, 40, { immediate: false })

watch(() => [props.text, props.placeholder] as const, () => {
	started = Date.now()
	if (calm.value && props.text) {
		shown.value = props.text
		emit('settled')
		return
	}
	resume()
}, { immediate: true })
</script>

<template>
	<span class="font-mono" :aria-label="text || undefined" :aria-busy="!text">{{ shown }}</span>
</template>
