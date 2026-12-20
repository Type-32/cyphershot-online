<script setup lang="ts">
/** Sound, vibration and reduce-effects switches; a popover button unless `inline`. */
defineProps<{ inline?: boolean }>()
const { t } = useI18n()
const settings = useFeedbackSettings()
const feedback = useFeedback()
const shared = usePublicSettings()
const keys = ['sound', 'vibration', 'reduce'] as const
/** The slider shows the player's own volume, or the default until they move it. */
const volume = computed({
	get: () => settings.value.volume ?? shared.value.volume,
	set: (value: number) => settings.value.volume = value,
})

function toggle(key: typeof keys[number], value: boolean) {
	settings.value[key] = value
	feedback('tick')
}
</script>

<template>
	<div v-if="inline" class="space-y-3">
		<USwitch v-for="key in keys" :key="key" :model-value="settings[key]" :label="t(`feedback.${key}`)" @update:model-value="toggle(key, $event)" />
		<UFormField :label="t('feedback.volume', { value: volume })">
			<USlider v-model="volume" :min="0" :max="100" :step="5" :disabled="!settings.sound" :aria-label="t('feedback.volume', { value: volume })" @value-commit="feedback('tick')" />
		</UFormField>
	</div>
	<UPopover v-else>
		<UButton :icon="settings.sound ? 'i-lucide-volume-2' : 'i-lucide-volume-x'" color="neutral" variant="ghost" :aria-label="t('feedback.title')" />
		<template #content>
			<div class="space-y-3 p-4">
				<USwitch v-for="key in keys" :key="key" :model-value="settings[key]" :label="t(`feedback.${key}`)" @update:model-value="toggle(key, $event)" />
				<UFormField :label="t('feedback.volume', { value: volume })" class="w-48">
					<USlider v-model="volume" :min="0" :max="100" :step="5" :disabled="!settings.sound" :aria-label="t('feedback.volume', { value: volume })" @value-commit="feedback('tick')" />
				</UFormField>
			</div>
		</template>
	</UPopover>
</template>
