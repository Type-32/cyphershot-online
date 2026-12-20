<script setup lang="ts">
import type { FormError } from '@nuxt/ui'
import { defaultSettings, settingsSchema, type Settings } from '#shared/settings'

definePageMeta({ layout: 'admin', middleware: ['admin'] })
const { t } = useI18n()
useHead({ title: () => t('admin.nav.settings') })
const f = useFormat()
const toast = useToast()
const { user } = useAuthSession()
const isAdmin = computed(() => user.value?.role === 'admin')

type Change = { path: string, from: string, to: string }
type Page = { version: number | null, values: Settings, history: { version: number, author: string | null, createdAt: string, changes: Change[] }[] }
const { data, refresh } = await useFetch<Page>('/api/v1/admin/settings')

const form = ref<Settings>(structuredClone(toRaw(data.value?.values ?? defaultSettings)))
watch(() => data.value?.values, values => values && (form.value = structuredClone(toRaw(values))))
const changed = computed(() => JSON.stringify(form.value) !== JSON.stringify(data.value?.values))
const loadShipped = () => form.value = structuredClone(defaultSettings)
const discard = () => form.value = structuredClone(toRaw(data.value?.values ?? defaultSettings))

/** Number fields per group: key, bounds, unit and when the change takes effect. */
type Field = { key: string, min: number, max: number, step?: number, unit: 's' | 'ms' | '%' | '', when: 'next' | 'now' }
const groups: { key: 'timers' | 'presence' | 'rounds' | 'clue' | 'grid' | 'feel', fields: Field[] }[] = [
	{ key: 'timers', fields: [
		{ key: 'inactivity', min: 30, max: 900, unit: 's', when: 'next' },
		{ key: 'warning', min: 10, max: 890, unit: 's', when: 'next' },
		{ key: 'reconnect', min: 15, max: 900, unit: 's', when: 'next' },
		{ key: 'pauseDelay', min: 0, max: 60, unit: 's', when: 'next' },
	] },
	{ key: 'presence', fields: [
		{ key: 'offline', min: 6, max: 120, unit: 's', when: 'now' },
		{ key: 'pollMatch', min: 1, max: 30, unit: 's', when: 'now' },
		{ key: 'pollLobby', min: 1, max: 60, unit: 's', when: 'now' },
	] },
	{ key: 'rounds', fields: [{ key: 'count', min: 1, max: 9, unit: '', when: 'next' }] },
	{ key: 'clue', fields: [
		{ key: 'words', min: 1, max: 6, unit: '', when: 'next' },
		{ key: 'length', min: 10, max: 200, unit: '', when: 'next' },
	] },
	{ key: 'grid', fields: [{ key: 'size', min: 4, max: 8, unit: '', when: 'next' }] },
	{ key: 'feel', fields: [
		{ key: 'sendMs', min: 0, max: 10_000, step: 100, unit: 'ms', when: 'next' },
		{ key: 'receiveMs', min: 0, max: 10_000, step: 100, unit: 'ms', when: 'next' },
		{ key: 'impactMs', min: 600, max: 6000, step: 100, unit: 'ms', when: 'next' },
	] },
]
const values = (group: typeof groups[number]['key']) => form.value[group] as Record<string, number>

function validate(state: Settings): FormError[] {
	const result = settingsSchema.safeParse(state)
	return result.success ? [] : result.error.issues.map(issue => ({ name: issue.path.join('.'), message: issue.message }))
}

const saving = ref(false)
async function save() {
	saving.value = true
	try {
		data.value = await $fetch<Page>('/api/v1/admin/settings', { method: 'PUT', body: { base: data.value?.version ?? null, values: form.value } })
		toast.add({ title: t('admin.settings.saved', { version: data.value.version }), color: 'success', icon: 'i-lucide-save' })
	} catch (error) {
		const code = errorCode(error)
		toast.add({ title: t('admin.settings.saveFailed'), description: code === 'STALE_ACTION' ? t('admin.settings.stale') : t(`errors.${code}`), color: 'error' })
		if (code === 'STALE_ACTION') await refresh()
	} finally {
		saving.value = false
	}
}

const onCount = computed(() => form.value.cards.filter(card => card.enabled).length)
const label = (path: string) => t(`admin.settings.labels.${path}`)
</script>

<template>
	<UDashboardPanel id="settings">
		<template #header>
			<UDashboardNavbar :title="t('admin.nav.settings')">
				<template #leading><UDashboardSidebarCollapse /></template>
				<template #right>
					<template v-if="isAdmin">
						<UButton color="neutral" variant="ghost" :label="t('admin.settings.shippedValues')" :disabled="saving" @click="loadShipped" />
						<UButton color="neutral" variant="outline" :label="t('admin.settings.discard')" :disabled="!changed || saving" @click="discard" />
						<UButton type="submit" form="settings-form" icon="i-lucide-save" :label="t('admin.settings.save')" :loading="saving" :disabled="!changed" />
					</template>
				</template>
			</UDashboardNavbar>
		</template>

		<template #body>
			<p class="shrink-0 text-sm text-muted">
				<template v-if="data?.version">{{ t('admin.settings.current', { version: data.version, author: data.history[0]?.author ?? '—', when: f.dateTime(data.history[0]?.createdAt ?? null) }) }}</template>
				<template v-else>{{ t('admin.settings.never') }}</template>
				{{ isAdmin ? t('admin.settings.how') : t('admin.settings.readOnly') }}
			</p>

			<UForm id="settings-form" :state="form" :validate="validate" :disabled="!isAdmin" class="shrink-0 space-y-4" @submit="save">
				<div class="grid gap-4 lg:grid-cols-2">
					<UCard v-for="group in groups" :key="group.key">
						<template #header>
							<h2 class="font-semibold text-highlighted">{{ t(`admin.settings.groups.${group.key}`) }}</h2>
						</template>
						<div class="space-y-3">
							<UFormField
								v-for="field in group.fields"
								:key="field.key"
								:name="`${group.key}.${field.key}`"
								:label="label(`${group.key}.${field.key}`)"
								:help="t(`admin.settings.when.${field.when}`, { min: field.min, max: field.max, unit: field.unit })"
							>
								<UInputNumber v-model="values(group.key)[field.key]" :min="field.min" :max="field.max" :step="field.step ?? 1" class="w-40" />
							</UFormField>
							<USwitch v-if="group.key === 'rounds'" v-model="form.rounds.tiebreak" :label="label('rounds.tiebreak')" :description="t('admin.settings.when.nextPlain')" />
						</div>
					</UCard>
					<UCard>
						<template #header>
							<h2 class="font-semibold text-highlighted">{{ t('admin.settings.groups.volume') }}</h2>
						</template>
						<UFormField name="volume" :label="label('volume')" :help="t('admin.settings.volumeHelp')">
							<div class="flex items-center gap-3">
								<USlider v-model="form.volume" :min="0" :max="100" :step="5" class="w-56" />
								<span class="w-12 tabular-nums">{{ form.volume }}%</span>
							</div>
						</UFormField>
					</UCard>
				</div>

				<UCard>
					<template #header>
						<div class="flex items-center justify-between gap-2">
							<div>
								<h2 class="font-semibold text-highlighted">{{ t('admin.settings.groups.cards') }}</h2>
								<p class="text-sm text-muted">{{ t('admin.settings.cardsHelp', { on: onCount, total: form.cards.length }) }}</p>
							</div>
							<UButton v-if="isAdmin" icon="i-lucide-plus" color="neutral" variant="outline" :label="t('admin.settings.addCard')" @click="form.cards.push({ low: '', high: '', enabled: true })" />
						</div>
					</template>
					<UFormField name="cards" class="mb-2" />
					<ul class="grid gap-2 md:grid-cols-2">
						<li v-for="(card, i) in form.cards" :key="i" class="flex items-center gap-2">
							<USwitch v-model="card.enabled" :aria-label="t('admin.settings.cardOn', { card: `${card.low}–${card.high}` })" />
							<UFormField :name="`cards.${i}.low`" class="flex-1"><UInput v-model="card.low" :aria-label="t('admin.settings.low')" :placeholder="t('admin.settings.low')" class="w-full" /></UFormField>
							<span class="text-muted" aria-hidden="true">→</span>
							<UFormField :name="`cards.${i}.high`" class="flex-1"><UInput v-model="card.high" :aria-label="t('admin.settings.high')" :placeholder="t('admin.settings.high')" class="w-full" /></UFormField>
							<UButton v-if="isAdmin" icon="i-lucide-trash-2" color="neutral" variant="ghost" :aria-label="t('admin.settings.removeCard')" @click="form.cards.splice(i, 1)" />
						</li>
					</ul>
				</UCard>
			</UForm>

			<UCard class="shrink-0">
				<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.settings.history') }}</h2></template>
				<p v-if="!data?.history.length" class="text-sm text-muted">{{ t('admin.settings.noHistory') }}</p>
				<ol class="divide-y divide-default">
					<li v-for="entry in data?.history" :key="entry.version" class="space-y-1 py-2 text-sm">
						<div class="flex flex-wrap items-center gap-2">
							<UBadge :label="t('admin.settings.versionLabel', { version: entry.version })" variant="subtle" />
							<span class="text-muted">{{ entry.author ?? '—' }} · {{ f.dateTime(entry.createdAt) }}</span>
							<ULink :to="`/admin/matches?version=${entry.version}`" class="text-primary hover:underline">{{ t('admin.settings.matchesOn') }}</ULink>
						</div>
						<ul class="ps-1 font-mono text-xs">
							<li v-for="change in entry.changes" :key="change.path">
								{{ change.path }}: <span class="text-muted">{{ change.from || '—' }}</span> → {{ change.to || '—' }}
							</li>
							<li v-if="!entry.changes.length" class="text-muted">{{ t('admin.settings.noChanges') }}</li>
						</ul>
					</li>
				</ol>
			</UCard>
		</template>
	</UDashboardPanel>
</template>
