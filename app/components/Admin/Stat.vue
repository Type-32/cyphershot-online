<script setup lang="ts">
defineProps<{ label: string, value: string | number, note?: string, icon?: string }>()
</script>

<template>
	<UCard :ui="{ body: 'flex items-start gap-3 sm:p-4' }">
		<UIcon v-if="icon" :name="icon" class="mt-1 size-5 shrink-0 text-primary" />
		<div class="min-w-0">
			<p class="text-xs uppercase tracking-wider text-muted">{{ label }}</p>
			<p class="text-2xl font-semibold tabular-nums text-highlighted">{{ value }}</p>
			<p v-if="note" class="truncate text-xs text-muted">{{ note }}</p>
		</div>
	</UCard>
</template>
