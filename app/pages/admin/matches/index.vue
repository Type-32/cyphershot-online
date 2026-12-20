<script setup lang="ts">
import { h, resolveComponent } from 'vue'
import type { TableColumn } from '@nuxt/ui'
import { matchPage, type MatchRow } from '#shared/admin'

definePageMeta({ layout: 'admin', middleware: ['admin'] })
const { t } = useI18n()
useHead({ title: () => t('admin.nav.matches') })
const f = useFormat()
const toast = useToast()
const { user } = useAuthSession()
const isAdmin = computed(() => user.value?.role === 'admin')

const route = useRoute()
const router = useRouter()
// Filters live in the URL, like the range.
// Selects use 'all' for no filter: a select item cannot hold an empty value.
const filter = (key: 'mode' | 'status' | 'from' | 'to' | 'version', none = '') => computed({
	get: () => (route.query[key] as string | undefined) || none,
	set: value => void router.replace({ query: { ...route.query, [key]: value && value !== none ? value : undefined, page: undefined } }),
})
const mode = filter('mode', 'all')
const status = filter('status', 'all')
const from = filter('from')
const to = filter('to')
const version = filter('version')
const page = computed({
	get: () => Number(route.query.page) || 1,
	set: value => void router.replace({ query: { ...route.query, page: value > 1 ? value : undefined } }),
})
const query = computed(() => ({
	mode: mode.value === 'all' ? undefined : mode.value,
	status: status.value === 'all' ? undefined : status.value,
	from: from.value || undefined,
	to: to.value || undefined,
	version: version.value || undefined,
	page: page.value,
}))
const { data, status: loading, refresh } = await useFetch<{ items: MatchRow[], total: number }>('/api/v1/admin/matches', { query })

const selection = ref<Record<string, boolean>>({})
const selected = computed(() => Object.keys(selection.value).filter(id => selection.value[id]))
watch(query, () => selection.value = {})

const UCheckbox = resolveComponent('UCheckbox')
const UBadge = resolveComponent('UBadge')
const ULink = resolveComponent('ULink')
const result = (m: MatchRow) => m.status === 'abandoned' ? t(`admin.reasons.${m.endReason}`) : m.status === 'playing' ? t('admin.status.playing') : t(`admin.outcomes.${m.outcome}`)
const columns = computed<TableColumn<MatchRow>[]>(() => [
	...(isAdmin.value ? [{
		id: 'select',
		header: ({ table }) => h(UCheckbox, {
			'modelValue': table.getIsSomePageRowsSelected() ? 'indeterminate' : table.getIsAllPageRowsSelected(),
			'onUpdate:modelValue': (value: boolean | 'indeterminate') => table.toggleAllPageRowsSelected(!!value),
			'aria-label': t('admin.matches.selectAll'),
		}),
		cell: ({ row }) => h(UCheckbox, {
			'modelValue': row.getIsSelected(),
			'disabled': !row.getCanSelect(),
			'onUpdate:modelValue': (value: boolean | 'indeterminate') => row.toggleSelected(!!value),
			'aria-label': t('admin.matches.select'),
		}),
	} satisfies TableColumn<MatchRow>] : []),
	{ accessorKey: 'startedAt', header: t('admin.matches.started'), cell: ({ row }) => h(ULink, { to: `/admin/matches/${row.original.id}`, class: 'font-medium text-highlighted hover:underline' }, () => f.dateTime(row.original.startedAt)) },
	{ accessorKey: 'mode', header: t('admin.matches.mode'), cell: ({ row }) => h(UBadge, { label: t(`admin.modes.${row.original.mode}`), variant: 'subtle', color: 'neutral' }) },
	{ accessorKey: 'players', header: t('admin.matches.players'), cell: ({ row }) => row.original.players.join(', ') },
	{ accessorKey: 'status', header: t('admin.matches.result'), cell: ({ row }) => h(UBadge, { label: result(row.original), variant: 'subtle', color: row.original.status === 'finished' ? 'success' : row.original.status === 'abandoned' ? 'error' : 'info' }) },
	{ accessorKey: 'scores', header: t('admin.matches.score'), cell: ({ row }) => row.original.mode === 'coop' ? String(row.original.scores[0] + row.original.scores[1]) : row.original.scores.join(' – ') },
	{ accessorKey: 'rounds', header: t('admin.matches.rounds') },
	{ accessorKey: 'durationMs', header: t('admin.matches.duration'), cell: ({ row }) => f.clock(row.original.durationMs) },
	{ accessorKey: 'letters', header: t('admin.matches.letters') },
	{ accessorKey: 'settingsVersion', header: t('admin.matches.version'), cell: ({ row }) => row.original.settingsVersion ?? t('admin.settings.shipped') },
])

const confirming = ref(false)
const deleting = ref(false)
async function remove() {
	deleting.value = true
	try {
		const { deleted } = await $fetch<{ deleted: number }>('/api/v1/admin/matches', { method: 'DELETE', body: { ids: selected.value } })
		toast.add({ title: t('admin.matches.deleted', { count: deleted }, deleted), color: 'success', icon: 'i-lucide-trash-2' })
		selection.value = {}
		confirming.value = false
		await refresh()
	} catch (error) {
		toast.add({ title: t('admin.matches.deleteFailed'), description: t(`errors.${errorCode(error)}`), color: 'error' })
	} finally {
		deleting.value = false
	}
}
const modes = computed(() => [{ label: t('admin.all'), value: 'all' }, { label: t('admin.modes.classic'), value: 'classic' }, { label: t('admin.modes.coop'), value: 'coop' }])
const statuses = computed(() => [{ label: t('admin.all'), value: 'all' }, ...(['finished', 'abandoned', 'playing'] as const).map(value => ({ label: t(`admin.status.${value}`), value }))])
</script>

<template>
	<UDashboardPanel id="matches">
		<template #header>
			<UDashboardNavbar :title="t('admin.nav.matches')">
				<template #leading><UDashboardSidebarCollapse /></template>
				<template #right>
					<UButton
						v-if="isAdmin"
						:label="t('admin.matches.delete', { count: selected.length }, selected.length)"
						icon="i-lucide-trash-2"
						color="error"
						variant="subtle"
						:disabled="!selected.length"
						@click="confirming = true"
					/>
				</template>
			</UDashboardNavbar>
			<UDashboardToolbar>
				<template #left>
					<USelect v-model="mode" :items="modes" :aria-label="t('admin.matches.mode')" class="w-32" />
					<USelect v-model="status" :items="statuses" :aria-label="t('admin.matches.result')" class="w-36" />
					<UInput v-model="from" type="date" :aria-label="t('admin.matches.from')" />
					<UInput v-model="to" type="date" :aria-label="t('admin.matches.to')" />
					<UInput v-model="version" type="number" min="0" :placeholder="t('admin.matches.version')" :aria-label="t('admin.matches.versionFilter')" class="w-28" />
				</template>
				<template #right>
					<span class="text-sm text-muted">{{ t('admin.matches.total', { count: data?.total ?? 0 }) }}</span>
				</template>
			</UDashboardToolbar>
		</template>

		<template #body>
			<UTable
				v-model:row-selection="selection"
				:data="data?.items ?? []"
				:columns="columns"
				:get-row-id="(row: MatchRow) => row.id"
				:row-selection-options="{ enableRowSelection: row => row.original.status !== 'playing' }"
				:loading="loading === 'pending'"
				:empty="t('admin.empty')"
				sticky
				class="shrink-0"
			/>
			<div class="flex justify-end">
				<UPagination v-model:page="page" :total="data?.total ?? 0" :items-per-page="matchPage" />
			</div>
		</template>
	</UDashboardPanel>

	<UModal v-model:open="confirming" :title="t('admin.matches.confirmTitle', { count: selected.length }, selected.length)" :description="t('admin.matches.confirmBody')">
		<template #footer="{ close }">
			<div class="flex w-full justify-end gap-2">
				<UButton color="neutral" variant="outline" :label="t('common.cancel')" @click="close" />
				<UButton color="error" icon="i-lucide-trash-2" :label="t('admin.matches.confirm')" :loading="deleting" @click="remove" />
			</div>
		</template>
	</UModal>
</template>
