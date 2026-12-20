<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { Tally, WordStats } from '#shared/admin'

definePageMeta({ layout: 'admin', middleware: ['admin'] })
const { t } = useI18n()
useHead({ title: () => t('admin.nav.words') })
const f = useFormat()
const range = useRange()
const { data, status } = await useFetch<WordStats>('/api/v1/admin/words', { query: { range } })

const columns = (first: string): TableColumn<Tally<string | number>>[] => [
	{ accessorKey: 'key', header: first },
	{ accessorKey: 'shots', header: t('admin.words.shots') },
	{ accessorKey: 'hitRate', header: t('admin.words.hitRate'), cell: ({ row }) => f.percent(row.original.hitRate) },
	{ accessorKey: 'avgOff', header: t('admin.words.avgOff'), cell: ({ row }) => f.decimal(row.original.avgOff) },
]
const lengths = computed(() => (data.value?.lengths ?? []).map(l => ({ label: t('admin.words.wordCount', { count: l.key }, l.key), hits: Math.round(l.hitRate * 100), off: Number(l.avgOff.toFixed(2)) })))
</script>

<template>
	<UDashboardPanel id="words">
		<template #header>
			<UDashboardNavbar :title="t('admin.nav.words')">
				<template #leading><UDashboardSidebarCollapse /></template>
				<template #right><AdminRange /></template>
			</UDashboardNavbar>
		</template>

		<template #body>
			<p class="text-sm text-muted">{{ t('admin.words.note', { count: data?.shots ?? 0 }) }}</p>
			<div class="grid gap-3 lg:grid-cols-2">
				<UCard>
					<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.words.byLength') }}</h2></template>
					<UChart v-if="lengths.length" type="bar" :data="lengths" index="label" :categories="[{ key: 'hits', label: t('admin.words.hitRatePercent'), color: 'var(--ui-primary)' }]" :height="220" :aria-label="t('admin.words.byLength')" />
					<UTable :data="data?.lengths ?? []" :columns="columns(t('admin.words.words'))" :loading="status === 'pending'" :empty="t('admin.empty')" class="mt-3" />
				</UCard>
				<UCard>
					<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.words.topWords') }}</h2></template>
					<UTable :data="data?.words ?? []" :columns="columns(t('admin.words.word'))" :loading="status === 'pending'" :empty="t('admin.empty')" class="max-h-[28rem]" sticky />
				</UCard>
			</div>
			<UCard class="shrink-0">
				<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.words.byPair') }}</h2></template>
				<UTable :data="data?.pairs ?? []" :columns="columns(t('admin.words.pair'))" :loading="status === 'pending'" :empty="t('admin.empty')" />
			</UCard>
		</template>
	</UDashboardPanel>
</template>
