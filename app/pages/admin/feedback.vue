<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { h, resolveComponent } from 'vue'
import type { FeedbackStats } from '#shared/admin'

definePageMeta({ layout: 'admin', middleware: ['admin'] })
const { t } = useI18n()
useHead({ title: () => t('admin.nav.feedback') })
const f = useFormat()
const range = useRange()
const { data, status } = await useFetch<FeedbackStats>('/api/v1/admin/feedback', { query: { range } })

const ULink = resolveComponent('ULink')
type Comment = FeedbackStats['comments'][number]
const columns = computed<TableColumn<Comment>[]>(() => [
	{ accessorKey: 'createdAt', header: t('admin.feedback.when'), cell: ({ row }) => h(ULink, { to: `/admin/matches/${row.original.gameId}`, class: 'text-highlighted hover:underline' }, () => f.dateTime(row.original.createdAt)) },
	{ accessorKey: 'username', header: t('admin.feedback.player') },
	{ accessorKey: 'mode', header: t('admin.matches.mode'), cell: ({ row }) => t(`admin.modes.${row.original.mode}`) },
	{ accessorKey: 'fun', header: t('game.feedback.ratings.fun.label'), cell: ({ row }) => row.original.fun ?? '—' },
	{ accessorKey: 'comment', header: t('admin.feedback.comment'), meta: { class: { td: 'whitespace-normal min-w-64' } } },
])
const bars = (counts: number[]) => counts.map((count, i) => ({ score: String(i + 1), count }))
const total = (list: { count: number }[]) => list.reduce((sum, row) => sum + row.count, 0)
</script>

<template>
	<UDashboardPanel id="feedback">
		<template #header>
			<UDashboardNavbar :title="t('admin.nav.feedback')">
				<template #leading><UDashboardSidebarCollapse /></template>
				<template #right><AdminRange /></template>
			</UDashboardNavbar>
		</template>

		<template #body>
			<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
				<UCard v-for="rating in data?.ratings" :key="rating.name">
					<div class="flex items-baseline justify-between gap-2">
						<h2 class="font-semibold text-highlighted">{{ t(`game.feedback.ratings.${rating.name}.label`) }}</h2>
						<span class="text-2xl font-semibold tabular-nums">{{ f.decimal(rating.average) }}<span class="text-sm text-muted"> / 5</span></span>
					</div>
					<UChart v-if="rating.total" type="bar" :data="bars(rating.counts)" index="score" :categories="[{ key: 'count', label: t('admin.feedback.answers'), color: 'var(--ui-primary)' }]" :height="110" :y-axis="false" :grid="false" :aria-label="t(`game.feedback.ratings.${rating.name}.label`)" />
					<p class="flex justify-between text-xs text-muted">
						<span>1 · {{ t(`game.feedback.ratings.${rating.name}.low`) }}</span>
						<span>{{ t('admin.feedback.answersCount', { count: rating.total }, rating.total) }}</span>
						<span>5 · {{ t(`game.feedback.ratings.${rating.name}.high`) }}</span>
					</p>
				</UCard>
			</div>

			<div class="grid gap-3 lg:grid-cols-2">
				<UCard>
					<template #header>
						<h2 class="font-semibold text-highlighted">{{ t('admin.feedback.similar') }}</h2>
						<p class="text-xs text-muted">{{ t('admin.feedback.allTime', { count: data?.answered ?? 0 }, data?.answered ?? 0) }}</p>
					</template>
					<p v-if="!data?.similar.length" class="text-sm text-muted">{{ t('admin.empty') }}</p>
					<ul class="space-y-2">
						<li v-for="row in data?.similar" :key="row.key" class="space-y-1 text-sm">
							<div class="flex justify-between"><span>{{ t(`game.feedback.similar.${row.key}`) }}</span><span class="tabular-nums">{{ row.count }}</span></div>
							<UProgress :model-value="row.count" :max="data?.answered || 1" size="sm" />
						</li>
					</ul>
				</UCard>
				<UCard>
					<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.feedback.problems') }}</h2></template>
					<p v-if="!data?.problems.length" class="text-sm text-muted">{{ t('admin.empty') }}</p>
					<ul class="space-y-2">
						<li v-for="row in data?.problems" :key="row.key" class="space-y-1 text-sm">
							<div class="flex justify-between"><span>{{ t(`game.feedback.problems.${row.key}`) }}</span><span class="tabular-nums">{{ row.count }}</span></div>
							<UProgress :model-value="row.count" :max="total(data?.problems ?? []) || 1" size="sm" color="error" />
						</li>
					</ul>
				</UCard>
			</div>

			<UCard class="shrink-0">
				<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.feedback.comments') }}</h2></template>
				<UTable :data="data?.comments ?? []" :columns="columns" :loading="status === 'pending'" :empty="t('admin.empty')" />
			</UCard>
		</template>
	</UDashboardPanel>
</template>
