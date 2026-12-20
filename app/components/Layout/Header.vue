<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

const { t } = useI18n()
const { user, loggedIn, signOut } = useAuthSession()
const title = useRuntimeConfig().public.siteName || 'CypherShot'

const menu = computed<DropdownMenuItem[][]>(() => [
	[{ label: user.value?.username, type: 'label' }],
	[
		{ label: t('nav.account'), icon: 'i-lucide-id-card', to: '/account' },
		...(user.value && satisfies(user.value, { minRole: 'moderator' }) ? [{ label: t('admin.title'), icon: 'i-lucide-chart-line', to: '/admin' }] : []),
	],
	[{ label: t('nav.signOut'), icon: 'i-lucide-log-out', color: 'error', onSelect: signOut }],
])
</script>

<template>
	<UHeader :toggle="false">
		<template #left>
			<NuxtLink to="/" class="flex select-none items-center gap-2 text-highlighted">
				<Logo class="size-7 text-primary" />
				<span class="font-brand text-xl uppercase tracking-widest">{{ title }}</span>
			</NuxtLink>
		</template>
		<template #right>
			<ClientOnly>
				<FeedbackSettings />
				<UColorModeButton color="neutral" variant="ghost" />
				<template v-if="loggedIn">
					<UButton :label="t('nav.play')" to="/play" icon="i-lucide-crosshair" variant="soft" />
					<UDropdownMenu :items="menu">
						<UButton :avatar="{ src: user?.avatarUrl ?? undefined, icon: 'i-lucide-user-round' }" :aria-label="t('nav.account')" color="neutral" variant="ghost" square />
					</UDropdownMenu>
				</template>
				<UButton v-else :label="t('nav.signIn')" to="/signin" variant="soft" />
			</ClientOnly>
		</template>
	</UHeader>
</template>
