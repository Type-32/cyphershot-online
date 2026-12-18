<script setup lang="ts">
import { motion } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'

definePageMeta({ middleware: ['home-if-session-valid'] })

const { t } = useI18n()
useHead({ title: () => t('identity.signin.title') })
const legacy = useState('legacy-auth', () => {
	if (!import.meta.server) return false
	const config = useRuntimeConfig()
	const { clientId, clientSecret, discoveryUrl } = config.oauthLogto
	return !!(clientId && clientSecret && discoveryUrl && config.public.siteUrl)
})
const route = useRoute()
const feedback = useFeedback()
const next = computed(() => safeRedirect(route.query.redirect))
const signupLink = computed(() => ({ path: '/', query: route.query.redirect ? { redirect: next.value } : undefined }))

const length = 24
const cooldown = 60 // seconds; the server's rate-limit window
// The dossier cover tilts up and away once access is granted.
const lifted = { y: -32, rotate: -2, opacity: 0 }
const closed = { y: 0, rotate: 0, opacity: 1 }

const code = ref('')
const show = ref(false)
const pending = ref(false)
const opened = ref(false)
const shaking = ref(false)
const denied = ref(false)
const error = ref(route.query.enroll === 'failed' ? t('identity.enroll.failed') : '')
// Enrollment string lives only in this component.
const issued = ref('')
const { start: hideDenied } = useTimeoutFn(() => denied.value = false, beat.long, { immediate: false })
const { remaining, start: coolDown, isActive: cooling } = useCountdown(cooldown)

// Crockford base32: read O as 0 and I/L as 1, drop everything else.
const clean = (value: string) => value.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-HJKMNP-TV-Z]/g, '').slice(0, length)
const groups = computed(() => Math.floor(clean(code.value).length / 4))

function onType(event: Event) {
	const input = event.target as HTMLInputElement
	const chars = clean(input.value)
	const caret = clean(input.value.slice(0, input.selectionStart ?? input.value.length)).length
	if (Math.floor(chars.length / 4) > groups.value) feedback('tick')
	input.value = code.value = chars.match(/.{1,4}/g)?.join('-') ?? ''
	const at = Math.min(caret + Math.max(0, Math.floor((caret - 1) / 4)), input.value.length)
	input.setSelectionRange(at, at)
	error.value = ''
}

function fail(cause: unknown) {
	const reason = errorCode(cause)
	error.value = t(`errors.${reason}`)
	shaking.value = true
	feedback('alert')
	return reason
}

async function signIn() {
	if (groups.value < 6 || pending.value || cooling.value) return
	pending.value = true
	error.value = ''
	feedback('press')
	try {
		await $fetch('/api/v1/auth/login', { method: 'POST', body: { accountString: code.value } })
		opened.value = true
		feedback('slide')
		await promiseTimeout(beat.commit)
		await navigateTo(next.value, { replace: true })
	} catch (cause) {
		const reason = fail(cause)
		if (reason === 'INVALID_CREDENTIAL') {
			denied.value = true
			hideDenied()
		}
		if (reason === 'RATE_LIMITED') coolDown(cooldown)
	} finally {
		pending.value = false
	}
}

async function enroll() {
	if (pending.value) return
	pending.value = true
	error.value = ''
	feedback('press')
	try {
		const [response] = await Promise.all([
			$fetch('/api/v1/auth/enroll', { method: 'POST' }),
			promiseTimeout(beat.minFlight),
		])
		issued.value = response.accountString
	} catch (cause) {
		if (fail(cause) === 'INVALID_CREDENTIAL') error.value = t('identity.enroll.denied')
	} finally {
		pending.value = false
	}
}
</script>

<template>
	<div class="flex flex-1 items-center justify-center px-4 py-10">
		<motion.div class="w-full max-w-md" :initial="false" :animate="opened ? lifted : closed" :transition="spring.drift">
			<UCard>
				<template #header>
					<p class="font-mono text-xs uppercase tracking-[0.3em] text-primary">{{ t('identity.signin.kicker') }}</p>
					<h1 class="font-brand text-2xl uppercase tracking-widest text-highlighted">
						{{ route.query.enroll === '1' ? t('identity.enroll.title') : t('identity.signin.title') }}
					</h1>
				</template>

				<AccountStringReveal v-if="issued" :value="issued" :action="t('common.continue')" @continue="navigateTo(next, { replace: true })" />

				<div v-else-if="route.query.enroll === '1'" class="space-y-4">
					<p class="text-sm text-muted">{{ t('identity.enroll.body') }}</p>
					<div :class="{ 'animate-nudge': shaking }" @animationend="shaking = false">
						<UButton block size="lg" :aria-busy="pending" :aria-label="pending ? t('identity.signup.pending') : undefined" @click="enroll">
							<FxScramble v-if="pending" :placeholder="14" />
							<template v-else>{{ t('identity.enroll.submit') }}</template>
						</UButton>
					</div>
					<p v-if="error" role="alert" class="text-sm text-error">{{ error }}</p>
					<UButton variant="link" color="neutral" icon="i-lucide-arrow-left" :label="t('identity.enroll.back')" to="/signin" />
				</div>

				<form v-else class="space-y-5" @submit.prevent="signIn">
					<p class="text-sm text-muted">{{ t('identity.signin.body') }}</p>
					<UFormField :label="t('identity.signin.label')" name="accountString" :error="error || undefined">
						<div class="relative" :class="{ 'animate-nudge': shaking }" @animationend="shaking = false">
							<UInput
								:model-value="code"
								:type="show ? 'text' : 'password'"
								autocomplete="current-password"
								autocapitalize="characters"
								spellcheck="false"
								placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
								:readonly="pending || opened"
								autofocus
								size="xl"
								class="w-full"
								:ui="{ base: 'font-mono text-sm sm:text-base sm:tracking-wider', trailing: 'pe-1' }"
								@input="onType"
							>
								<template #trailing>
									<UButton
										:icon="show ? 'i-lucide-eye-off' : 'i-lucide-eye'"
										:aria-label="show ? t('identity.signin.hide') : t('identity.signin.show')"
										:aria-pressed="show"
										color="neutral"
										variant="link"
										@click="show = !show"
									/>
								</template>
							</UInput>
							<div class="pointer-events-none absolute inset-0 grid place-items-center">
								<AnimatePresence>
									<FxStamp v-if="denied" :label="t('identity.signin.denied')" color="error" silent />
								</AnimatePresence>
							</div>
						</div>
					</UFormField>
					<div class="flex gap-1" aria-hidden="true">
						<motion.span
							v-for="i in length / 4"
							:key="i"
							class="h-1 flex-1 origin-bottom"
							:class="i <= groups ? 'bg-primary' : 'bg-accented'"
							:initial="false"
							:animate="{ scaleY: i <= groups ? 1 : 0.5 }"
							:transition="spring.pop"
						/>
					</div>
					<UButton
						type="submit"
						block
						size="lg"
						class="relative overflow-hidden"
						:loading="pending"
						:disabled="groups < 6 || cooling"
					>
						{{ cooling ? t('identity.signin.wait', { seconds: remaining }) : t('identity.signin.submit') }}
						<motion.span
							v-if="cooling"
							class="absolute inset-x-0 bottom-0 h-1 origin-left bg-error"
							:initial="{ scaleX: 1 }"
							:animate="{ scaleX: 0 }"
							:transition="{ duration: cooldown, ease: 'linear' }"
						/>
					</UButton>
					<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
						<ULink :to="signupLink" class="text-primary underline-offset-4 hover:underline">{{ t('identity.signin.create') }}</ULink>
						<ULink v-if="legacy" to="/api/v1/auth/logto" external class="text-muted underline-offset-4 hover:underline">{{ t('identity.enroll.link') }}</ULink>
					</div>
				</form>
			</UCard>
		</motion.div>
	</div>
</template>
