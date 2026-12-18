<script setup lang="ts">
/** Sound, vibration and reduce-effects switches; a popover button unless `inline`. */
defineProps<{ inline?: boolean }>()
const { t } = useI18n()
const settings = useFeedbackSettings()
const feedback = useFeedback()
const keys = ['sound', 'vibration', 'reduce'] as const

function toggle(key: typeof keys[number], value: boolean) {
	settings.value[key] = value
	feedback('tick')
}
</script>

<template>
	<div v-if="inline" class="space-y-3">
		<USwitch v-for="key in keys" :key="key" :model-value="settings[key]" :label="t(`feedback.${key}`)" @update:model-value="toggle(key, $event)" />
	</div>
	<UPopover v-else>
		<UButton :icon="settings.sound ? 'i-lucide-volume-2' : 'i-lucide-volume-x'" color="neutral" variant="ghost" :aria-label="t('feedback.title')" />
		<template #content>
			<div class="space-y-3 p-4">
				<USwitch v-for="key in keys" :key="key" :model-value="settings[key]" :label="t(`feedback.${key}`)" @update:model-value="toggle(key, $event)" />
			</div>
		</template>
	</UPopover>
</template>
