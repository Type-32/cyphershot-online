<script setup lang="ts">
import type { Overview } from '#shared/admin'
import { ratings } from '#shared/feedback'

definePageMeta({ layout: 'admin', middleware: ['admin'] })
const { t } = useI18n()
useHead({ title: () => t('admin.nav.overview') })
const f = useFormat()
const range = useRange()
const { data, status } = await useFetch<Overview>('/api/v1/admin/overview', { query: { range } })

const days = computed(() => data.value?.days ?? [])
const todayActive = computed(() => days.value.at(-1)?.active ?? 0)
const weekAverage = computed(() => {
	const week = days.value.slice(-7)
	return week.length ? week.reduce((sum, d) => sum + d.active, 0) / week.length : 0
})
const ended = computed(() => days.value.reduce((sum, d) => sum + d.finished + d.abandoned, 0))
const finishedShare = computed(() => ended.value ? days.value.reduce((sum, d) => sum + d.finished, 0) / ended.value : null)
const labelled = computed(() => days.value.map(d => ({ ...d, label: f.day(d.day) })))
</script>

<template>
	<UDashboardPanel id="overview">
		<template #header>
			<UDashboardNavbar :title="t('admin.nav.overview')">
				<template #leading><UDashboardSidebarCollapse /></template>
				<template #right><AdminRange /></template>
			</UDashboardNavbar>
		</template>

		<template #body>
			<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<AdminStat icon="i-lucide-user-check" :label="t('admin.overview.today')" :value="todayActive" :note="t('admin.overview.utc')" />
				<AdminStat icon="i-lucide-calendar-range" :label="t('admin.overview.week')" :value="f.decimal(weekAverage)" />
				<AdminStat icon="i-lucide-mountain" :label="t('admin.overview.peak')" :value="data?.peak?.active ?? 0" :note="data?.peak ? f.day(data.peak.day) : undefined" />
				<AdminStat icon="i-lucide-users" :label="t('admin.overview.players')" :value="data?.players ?? 0" />
			</div>

			<UCard class="shrink-0">
				<template #header>
					<h2 class="font-semibold text-highlighted">{{ t('admin.overview.playersChart') }}</h2>
				</template>
				<UChart
					v-if="labelled.length"
					type="area"
					curve="monotone"
					:data="labelled"
					index="label"
					:categories="[{ key: 'active', label: t('admin.overview.active'), color: 'var(--ui-primary)' }, { key: 'new', label: t('admin.overview.new'), color: 'var(--ui-info)' }]"
					:height="280"
					legend
					:aria-label="t('admin.overview.playersChart')"
				/>
				<p v-else-if="status !== 'pending'" class="text-sm text-muted">{{ t('admin.empty') }}</p>
			</UCard>

			<div class="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<UCard>
					<template #header>
						<h2 class="font-semibold text-highlighted">{{ t('admin.overview.matchesChart') }}</h2>
					</template>
					<UChart
						v-if="labelled.length"
						type="bar"
						stacked
						:data="labelled"
						index="label"
						:categories="[{ key: 'finished', label: t('admin.status.finished'), color: 'var(--ui-success)' }, { key: 'abandoned', label: t('admin.status.abandoned'), color: 'var(--ui-error)' }]"
						:height="220"
						legend
						:aria-label="t('admin.overview.matchesChart')"
					/>
				</UCard>

				<UCard :ui="{ body: 'space-y-3' }">
					<template #header>
						<h2 class="font-semibold text-highlighted">{{ t('admin.overview.inRange') }}</h2>
					</template>
					<dl class="grid grid-cols-2 gap-3 text-sm">
						<div><dt class="text-muted">{{ t('admin.overview.finishedShare') }}</dt><dd class="text-lg font-semibold tabular-nums">{{ f.percent(finishedShare) }}</dd></div>
						<div><dt class="text-muted">{{ t('admin.overview.median') }}</dt><dd class="text-lg font-semibold tabular-nums">{{ f.clock(data?.medianMs) }}</dd></div>
						<div><dt class="text-muted">{{ t('admin.overview.hitRate') }}</dt><dd class="text-lg font-semibold tabular-nums">{{ f.percent(data?.hitRate) }}</dd></div>
						<div><dt class="text-muted">{{ t('admin.overview.letters') }}</dt><dd class="text-lg font-semibold tabular-nums">{{ data?.letters ?? 0 }}</dd></div>
					</dl>
					<USeparator />
					<p class="text-xs uppercase tracking-wider text-muted">{{ t('admin.overview.ratings') }}</p>
					<ul class="space-y-1 text-sm">
						<li v-for="name in ratings" :key="name" class="flex justify-between gap-2">
							<span>{{ t(`game.feedback.ratings.${name}.label`) }}</span>
							<span class="tabular-nums font-medium">{{ f.decimal(data?.ratings[name]) }} <span class="text-muted">/ 5</span></span>
						</li>
					</ul>
				</UCard>
			</div>
		</template>
	</UDashboardPanel>
</template>
