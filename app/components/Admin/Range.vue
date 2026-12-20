<script setup lang="ts">
import { ranges } from '#shared/admin'

const { t } = useI18n()
const range = useRange()
</script>

<template>
	<UFieldGroup :aria-label="t('admin.range.label')">
		<UButton
			v-for="value in ranges"
			:key="value"
			:label="t(`admin.range.${value}`)"
			size="sm"
			color="neutral"
			:variant="range === value ? 'solid' : 'outline'"
			:aria-pressed="range === value"
			@click="range = value"
		/>
	</UFieldGroup>
</template>
