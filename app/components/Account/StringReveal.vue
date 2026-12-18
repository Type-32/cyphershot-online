<script setup lang="ts">
import { motion } from 'motion-v'

/** One-time display of a freshly issued account string: decrypts, copies, and unlocks the next step once saved. */
const props = defineProps<{ value: string, username?: string, action: string }>()
const emit = defineEmits<{ continue: [] }>()
const { t } = useI18n()
const feedback = useFeedback()
const { copy, copied } = useClipboard()
const field = useTemplateRef('field')
const settled = ref(false)
const flash = ref(0)
const stamped = ref(false)
const ticked = ref(false)
const manual = ref(false)
const ready = computed(() => stamped.value || ticked.value)
const groups = computed(() => props.value.split('-'))

function markCopied() {
	flash.value++
	stamped.value = true
	manual.value = false
}

async function copyString() {
	feedback('press')
	await copy(props.value)
	if (copied.value) return markCopied()
	// Password fields refuse copying, so show the text before selecting it.
	manual.value = true
	await nextTick()
	field.value?.focus()
	field.value?.select()
}

function tick(value: boolean | 'indeterminate') {
	ticked.value = value === true
	feedback('tick')
}
</script>

<template>
	<form class="space-y-4" @submit.prevent="ready && emit('continue')">
		<div class="space-y-1">
			<h2 class="font-brand text-xl uppercase tracking-widest text-highlighted">{{ t('identity.reveal.title') }}</h2>
			<p id="account-string-warning" class="text-sm text-muted">{{ t('identity.reveal.warning') }}</p>
		</div>
		<input v-if="username" type="text" name="username" autocomplete="username" :value="username" readonly tabindex="-1" aria-hidden="true" class="sr-only">
		<div class="relative">
			<label for="account-string" class="sr-only">{{ t('identity.reveal.label') }}</label>
			<input
				id="account-string"
				ref="field"
				name="password"
				:type="manual ? 'text' : 'password'"
				autocomplete="new-password"
				readonly
				spellcheck="false"
				:value="value"
				aria-describedby="account-string-warning"
				class="w-full rounded-(--ui-radius) bg-elevated px-3 py-3 font-mono text-sm text-transparent caret-transparent ring ring-inset ring-default selection:bg-primary/30 focus-visible:outline-2 focus-visible:outline-primary sm:text-lg sm:tracking-wider"
				@copy="markCopied"
			>
			<div aria-hidden="true" class="pointer-events-none absolute inset-0 flex items-center px-3 font-mono text-sm text-highlighted sm:text-lg sm:tracking-wider">
				<FxScramble v-if="!settled" :text="value" @settled="settled = true" />
				<template v-else>
					<template v-for="(group, i) in groups" :key="i">
						<span class="relative">
							<motion.span
								v-if="flash"
								:key="flash"
								class="absolute inset-0 bg-primary/40"
								:initial="{ opacity: 0 }"
								:animate="{ opacity: [0, 1, 0] }"
								:transition="{ duration: beat.commit / 1000, delay: i * beat.freeze / 1000 }"
							/>
							<span class="relative">{{ group }}</span>
						</span>
						<span v-if="i < groups.length - 1">-</span>
					</template>
				</template>
			</div>
			<div class="pointer-events-none absolute -top-4 right-2">
				<AnimatePresence>
					<FxStamp v-if="stamped" :label="t('identity.reveal.copied')" />
				</AnimatePresence>
			</div>
		</div>
		<p v-if="manual" role="status" class="text-sm text-warning">{{ t('identity.reveal.manual') }}</p>
		<div class="flex flex-wrap items-center justify-between gap-3">
			<UButton icon="i-lucide-copy" :label="t('common.copy')" color="neutral" variant="outline" @click="copyString" />
			<UCheckbox :model-value="ticked" :label="t('identity.reveal.saved')" @update:model-value="tick" />
		</div>
		<motion.div :initial="false" :animate="{ scale: ready ? 1 : 0.94, opacity: ready ? 1 : 0.6 }" :transition="spring.pop">
			<UButton type="submit" block size="lg" trailing-icon="i-lucide-arrow-right" :label="action" :disabled="!ready" />
		</motion.div>
	</form>
</template>
