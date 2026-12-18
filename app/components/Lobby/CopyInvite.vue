<script setup lang="ts">
const props = defineProps<{ code: string }>()

const { t } = useI18n()
const feedback = useFeedback()
const link = computed(() => `${location.origin}/room/${props.code}`)
const copied = ref(false)
const failed = ref(false)
const { start } = useTimeoutFn(() => copied.value = false, beat.long, { immediate: false })

async function copy() {
	feedback('press')
	copied.value = false
	try {
		await navigator.clipboard.writeText(link.value)
		failed.value = false
		await nextTick()
		copied.value = true
		start()
	} catch {
		failed.value = true
	}
}
</script>

<template>
	<div class="flex flex-col items-start gap-1">
		<div class="relative">
			<UButton icon="i-lucide-link" :label="t('rooms.invite.copy')" color="neutral" variant="outline" @click="copy" />
			<div class="pointer-events-none absolute inset-0 flex items-center justify-center" role="status">
				<AnimatePresence>
					<FxStamp v-if="copied" :label="t('rooms.invite.copied')" />
				</AnimatePresence>
			</div>
		</div>
		<p v-if="failed" class="text-xs text-muted">
			{{ t('rooms.invite.manual') }} <code class="select-all font-mono text-highlighted">{{ link }}</code>
		</p>
	</div>
</template>
