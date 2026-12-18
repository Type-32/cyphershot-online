<script setup lang="ts">
import { motion } from 'motion-v'

const { t } = useI18n()
const lock = useLock()
const { user } = useAuthSession()
const claiming = ref(false)

async function playHere() {
	claiming.value = true
	try {
		await claimControl()
	} catch {
		// claimControl failures set their own lock (e.g. session) through the API error.
	} finally {
		claiming.value = false
	}
}

async function signInAgain() {
	user.value = null
	lock.value = null
	await navigateTo('/signin')
}
</script>

<template>
	<AnimatePresence>
		<motion.div
			v-if="lock"
			:initial="{ opacity: 0 }"
			:animate="{ opacity: 1 }"
			:exit="{ opacity: 0 }"
			class="fixed inset-0 z-50 grid place-items-center bg-default/90 p-6 backdrop-blur-sm"
			role="alertdialog"
			aria-modal="true"
			:aria-label="t(`lock.${lock}.title`)"
		>
			<div class="dossier w-full max-w-md space-y-4 p-6 ring ring-default">
				<p class="font-brand text-2xl uppercase tracking-widest text-highlighted">{{ t(`lock.${lock}.title`) }}</p>
				<p class="text-muted">{{ t(`lock.${lock}.body`) }}</p>
				<UButton v-if="lock === 'controller'" :loading="claiming" :label="t('lock.controller.action')" icon="i-lucide-monitor-smartphone" @click="playHere" />
				<UButton v-else-if="lock === 'session'" :label="t('lock.session.action')" icon="i-lucide-log-in" @click="signInAgain" />
			</div>
		</motion.div>
	</AnimatePresence>
</template>
