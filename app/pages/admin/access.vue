<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import { h, resolveComponent } from 'vue'
import type { StaffMember } from '#shared/admin'

definePageMeta({ layout: 'admin', middleware: ['admin'] })
const { t } = useI18n()
useHead({ title: () => t('admin.nav.access') })
const f = useFormat()
const toast = useToast()
const { user } = useAuthSession()
const isAdmin = computed(() => user.value?.role === 'admin')
const { data, status, refresh } = await useFetch<StaffMember[]>('/api/v1/admin/access')

const accountId = ref('')
const granting = ref(false)
async function grant() {
	granting.value = true
	try {
		const member = await $fetch<StaffMember>('/api/v1/admin/access', { method: 'POST', body: { userId: accountId.value.trim() } })
		toast.add({ title: t('admin.access.granted', { name: member.username }), color: 'success', icon: 'i-lucide-shield-check' })
		accountId.value = ''
		await refresh()
	} catch (error) {
		const code = errorCode(error)
		toast.add({ title: t('admin.access.grantFailed'), description: code === 'INVALID_ROLE' ? t('admin.access.alreadyStaff') : t(`errors.${code}`), color: 'error' })
	} finally {
		granting.value = false
	}
}

const revoking = ref<StaffMember | null>(null)
async function revoke() {
	const member = revoking.value!
	try {
		await $fetch(`/api/v1/admin/access/${encodeURIComponent(member.id)}`, { method: 'DELETE' })
		toast.add({ title: t('admin.access.revoked', { name: member.username }), color: 'success' })
		revoking.value = null
		await refresh()
	} catch (error) {
		toast.add({ title: t('admin.access.revokeFailed'), description: t(`errors.${errorCode(error)}`), color: 'error' })
	}
}

const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')
const columns = computed<TableColumn<StaffMember>[]>(() => [
	{ accessorKey: 'username', header: t('admin.access.name') },
	{ accessorKey: 'role', header: t('admin.access.role'), cell: ({ row }) => h(UBadge, { label: t(`admin.roles.${row.original.role}`), variant: 'subtle', color: row.original.role === 'admin' ? 'primary' : 'neutral' }) },
	{ accessorKey: 'id', header: t('identity.account.id'), cell: ({ row }) => h('code', { class: 'font-mono text-xs' }, row.original.id) },
	{ accessorKey: 'createdAt', header: t('admin.access.since'), cell: ({ row }) => f.dateTime(row.original.createdAt) },
	{
		id: 'actions',
		cell: ({ row }) => isAdmin.value && row.original.role === 'moderator'
			? h(UButton, { label: t('admin.access.revoke'), color: 'error', variant: 'ghost', size: 'sm', onClick: () => revoking.value = row.original })
			: null,
	},
])
</script>

<template>
	<UDashboardPanel id="access">
		<template #header>
			<UDashboardNavbar :title="t('admin.nav.access')">
				<template #leading><UDashboardSidebarCollapse /></template>
			</UDashboardNavbar>
		</template>

		<template #body>
			<UCard class="shrink-0" v-if="isAdmin">
				<template #header>
					<h2 class="font-semibold text-highlighted">{{ t('admin.access.grantTitle') }}</h2>
					<p class="text-sm text-muted">{{ t('admin.access.grantHelp') }}</p>
				</template>
				<form class="flex flex-wrap gap-2" @submit.prevent="grant">
					<UInput v-model="accountId" :placeholder="t('identity.account.id')" :aria-label="t('identity.account.id')" class="min-w-72 flex-1 font-mono" required />
					<UButton type="submit" icon="i-lucide-user-plus" :label="t('admin.access.grant')" :loading="granting" :disabled="!accountId.trim()" />
				</form>
			</UCard>
			<p v-else class="text-sm text-muted">{{ t('admin.access.readOnly') }}</p>

			<UCard class="shrink-0">
				<template #header>
					<h2 class="font-semibold text-highlighted">{{ t('admin.access.listTitle') }}</h2>
					<p class="text-sm text-muted">{{ t('admin.access.listHelp') }}</p>
				</template>
				<UTable :data="data ?? []" :columns="columns" :loading="status === 'pending'" />
			</UCard>
		</template>
	</UDashboardPanel>

	<UModal :open="!!revoking" :title="t('admin.access.confirmTitle', { name: revoking?.username ?? '' })" :description="t('admin.access.confirmBody')" @update:open="open => !open && (revoking = null)">
		<template #footer="{ close }">
			<div class="flex w-full justify-end gap-2">
				<UButton color="neutral" variant="outline" :label="t('common.cancel')" @click="close" />
				<UButton color="error" :label="t('admin.access.revoke')" @click="revoke" />
			</div>
		</template>
	</UModal>
</template>
