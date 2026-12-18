<script setup lang="ts">
const { t } = useI18n()
const settings = useFeedbackSettings()
const title = useRuntimeConfig().public.siteName || 'CypherShot'
const description = t('app.description')

useHead({
	meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1' }],
	link: [{ rel: 'icon', href: '/favicon.ico' }],
	htmlAttrs: { lang: 'en', class: () => settings.value.reduce ? 'reduce-effects' : '' },
	titleTemplate: chunk => chunk && chunk !== title ? `${chunk} · ${title}` : title,
})
useSeoMeta({ title, description, ogTitle: title, ogDescription: description })
</script>

<template>
	<UApp :toaster="{ position: 'bottom-right' }">
		<MotionConfig :reduced-motion="settings.reduce ? 'always' : 'user'">
			<NuxtLoadingIndicator color="var(--ui-primary)" />
			<NuxtLayout>
				<NuxtPage />
			</NuxtLayout>
			<LockScreen />
		</MotionConfig>
	</UApp>
</template>
