<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import type { z } from 'zod'
import { motion } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'
import { signupSchema } from '#shared/profile'

const { t } = useI18n()
const route = useRoute()
const toast = useToast()
const feedback = useFeedback()
const { user, loggedIn, refresh } = useAuthSession()
const form = reactive({ username: '' })
const pending = ref(false)
const shaking = ref(false)
// The string lives only here: never in shared state, storage, the URL or logs.
const accountString = ref('')
const next = computed(() => safeRedirect(route.query.redirect))
const steps = ['plant', 'describe', 'shoot'] as const
const modes = [
	{ key: 'classic', icon: 'i-lucide-swords' },
	{ key: 'coop', icon: 'i-lucide-handshake' },
] as const
const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: spring.snap }

// Prerendered page: the session is only known in the browser. Signup must stay usable if the server is down.
onMounted(() => refresh().catch(() => {}))

async function signup(event: FormSubmitEvent<z.output<typeof signupSchema>>) {
	if (pending.value) return
	pending.value = true
	feedback('press')
	try {
		const [response] = await Promise.all([
			$fetch('/api/v1/auth/signup', { method: 'POST', body: event.data }),
			promiseTimeout(beat.minFlight),
		])
		accountString.value = response.accountString
		// Signup also signs in: update the header without leaving the reveal.
		void refresh().catch(() => {})
	} catch (error) {
		shaking.value = true
		feedback('alert')
		toast.add({ title: t('identity.signup.failed'), description: t(`errors.${errorCode(error)}`), color: 'error', icon: 'i-lucide-octagon-x' })
	} finally {
		pending.value = false
	}
}
</script>

<template>
	<div class="mx-auto grid w-full max-w-6xl items-start gap-10 px-4 py-10 lg:grid-cols-[1.25fr_1fr] lg:py-16">
		<section class="space-y-10">
			<div class="space-y-4">
				<p class="font-mono text-xs uppercase tracking-[0.3em] text-primary">{{ t('identity.landing.kicker') }}</p>
				<h1 class="font-brand text-4xl uppercase tracking-wider text-highlighted sm:text-5xl">{{ t('identity.landing.title') }}</h1>
				<p class="max-w-prose text-lg text-muted">{{ t('identity.landing.pitch') }}</p>
			</div>
			<ol class="space-y-5">
				<li v-for="(step, i) in steps" :key="step" class="flex gap-4">
					<span class="font-mono text-2xl text-primary">{{ String(i + 1).padStart(2, '0') }}</span>
					<div>
						<h2 class="font-brand text-lg uppercase tracking-widest text-highlighted">{{ t(`identity.landing.steps.${step}.title`) }}</h2>
						<p class="text-muted">{{ t(`identity.landing.steps.${step}.body`) }}</p>
					</div>
				</li>
			</ol>
			<div class="grid gap-4 sm:grid-cols-2">
				<UCard v-for="mode in modes" :key="mode.key">
					<div class="flex items-center justify-between gap-2">
						<h2 class="flex items-center gap-2 font-brand text-lg uppercase tracking-widest text-highlighted">
							<UIcon :name="mode.icon" class="size-5 text-primary" />
							{{ t(`identity.landing.modes.${mode.key}.title`) }}
						</h2>
						<UBadge :label="t(`identity.landing.modes.${mode.key}.players`)" color="neutral" variant="outline" />
					</div>
					<p class="mt-2 text-sm text-muted">{{ t(`identity.landing.modes.${mode.key}.body`) }}</p>
				</UCard>
			</div>
		</section>

		<UCard class="lg:sticky lg:top-24">
			<AnimatePresence mode="wait" :initial="false">
				<motion.div v-if="accountString" key="reveal" v-bind="fade">
					<AccountStringReveal :value="accountString" :username="form.username" :action="t('common.continue')" @continue="navigateTo(next)" />
				</motion.div>
				<motion.div v-else-if="loggedIn" key="signed-in" v-bind="fade" class="space-y-4">
					<h2 class="font-brand text-xl uppercase tracking-widest text-highlighted">{{ t('identity.landing.welcome', { name: user?.username }) }}</h2>
					<UButton :to="next" block size="lg" trailing-icon="i-lucide-arrow-right" :label="t('identity.landing.continue')" />
				</motion.div>
				<motion.div v-else key="signup" v-bind="fade" class="space-y-5">
					<div class="space-y-1">
						<h2 class="font-brand text-xl uppercase tracking-widest text-highlighted">{{ t('identity.signup.title') }}</h2>
						<p class="text-sm text-muted">{{ t('identity.signup.body') }}</p>
					</div>
					<UForm :state="form" :schema="signupSchema" class="space-y-4" @submit="signup">
						<UFormField :label="t('identity.signup.name')" :help="t('identity.signup.nameHelp')" name="username" required>
							<UInput v-model="form.username" autocomplete="nickname" :maxlength="32" :disabled="pending" class="w-full" />
						</UFormField>
						<motion.div
							:animate="{ scale: pending ? 0.97 : 1 }"
							:transition="spring.pop"
							:class="{ 'animate-nudge': shaking }"
							@animationend="shaking = false"
						>
							<UButton type="submit" block size="lg" :aria-busy="pending" :aria-label="pending ? t('identity.signup.pending') : undefined">
								<FxScramble v-if="pending" :placeholder="14" />
								<template v-else>{{ t('identity.signup.submit') }}</template>
							</UButton>
						</motion.div>
						<p class="text-xs text-muted">{{ t('identity.signup.notice') }}</p>
					</UForm>
					<p class="text-sm text-muted">
						{{ t('identity.signup.haveString') }}
						<ULink :to="{ path: '/signin', query: route.query.redirect ? { redirect: next } : undefined }" class="text-primary underline-offset-4 hover:underline">{{ t('identity.signup.signIn') }}</ULink>
					</p>
				</motion.div>
			</AnimatePresence>
		</UCard>
	</div>
</template>
