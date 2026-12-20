<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const { user } = useAuthSession()

const items = computed<NavigationMenuItem[][]>(() => [[
	{ label: t('admin.nav.overview'), icon: 'i-lucide-chart-line', to: '/admin', exact: true },
	{ label: t('admin.nav.matches'), icon: 'i-lucide-swords', to: '/admin/matches' },
	{ label: t('admin.nav.words'), icon: 'i-lucide-whole-word', to: '/admin/words' },
	{ label: t('admin.nav.feedback'), icon: 'i-lucide-mail', to: '/admin/feedback' },
	{ label: t('admin.nav.settings'), icon: 'i-lucide-sliders-horizontal', to: '/admin/settings' },
	{ label: t('admin.nav.access'), icon: 'i-lucide-shield-check', to: '/admin/access' },
], [
	{ label: t('admin.nav.back'), icon: 'i-lucide-arrow-left', to: '/play' },
]])
</script>

<template>
	<UDashboardGroup storage="local" storage-key="cyphershot-admin">
		<UDashboardSidebar collapsible resizable :ui="{ footer: 'border-t border-default' }">
			<template #header="{ collapsed }">
				<NuxtLink to="/admin" class="flex items-center gap-2 text-highlighted">
					<Logo class="size-6 shrink-0 text-primary" />
					<span v-if="!collapsed" class="font-brand text-sm uppercase tracking-widest">{{ t('admin.title') }}</span>
				</NuxtLink>
			</template>

			<template #default="{ collapsed }">
				<UNavigationMenu :collapsed="collapsed" :items="items[0]" orientation="vertical" tooltip />
				<UNavigationMenu :collapsed="collapsed" :items="items[1]" orientation="vertical" tooltip class="mt-auto" />
			</template>

			<template #footer="{ collapsed }">
				<div class="flex min-w-0 items-center gap-2">
					<UAvatar :src="user?.avatarUrl ?? undefined" icon="i-lucide-user-round" size="xs" />
					<template v-if="!collapsed">
						<span class="truncate text-sm">{{ user?.username }}</span>
						<UBadge :label="t(`admin.roles.${user?.role}`)" variant="subtle" size="sm" />
					</template>
				</div>
			</template>
		</UDashboardSidebar>

		<slot />
	</UDashboardGroup>
</template>
