<script setup lang="ts">
import type { FormSubmitEvent } from '@nuxt/ui'
import type { z } from 'zod'
import { promiseTimeout } from '@vueuse/core'
import { profilePatch } from '#shared/profile'

definePageMeta({ middleware: ['signin-if-session-invalid'] })

const { t } = useI18n()
useHead({ title: () => t('identity.account.title') })
const toast = useToast()
const feedback = useFeedback()
const { user, updateMe, signOut } = useMe()
const { copy, copied } = useClipboard()

const profile = reactive({ username: user.value?.username ?? '' })
const saving = ref(false)
const saved = ref(false)
const nameError = ref('')
const nameShake = ref(false)
const unchanged = computed(() => profile.username.trim() === user.value?.username)
watch(() => profile.username, () => {
	saved.value = false
	nameError.value = ''
})

async function save(event: FormSubmitEvent<z.output<typeof profilePatch>>) {
	if (saving.value) return
	saving.value = true
	feedback('press')
	try {
		await updateMe(event.data)
		profile.username = user.value?.username ?? profile.username
		await nextTick()
		saved.value = true
	} catch (error) {
		nameError.value = t(`errors.${errorCode(error)}`)
		nameShake.value = true
		feedback('alert')
	} finally {
		saving.value = false
	}
}

const confirming = ref(false)
const rotating = ref(false)
const rotateError = ref('')
const rotateShake = ref(false)
// The new string lives only in this component.
const fresh = ref('')
const uncertain = new Set(['SERVICE_UNAVAILABLE', 'REQUEST_TIMEOUT', 'INTERNAL_ERROR'])

function openConfirm() {
	rotateError.value = ''
	confirming.value = true
	feedback('press')
}

async function rotate() {
	if (rotating.value) return
	rotating.value = true
	rotateError.value = ''
	feedback('press')
	try {
		const [response] = await Promise.all([
			$fetch('/api/v1/auth/rotate', { method: 'POST', body: { confirm: true } }),
			promiseTimeout(beat.minFlight),
		])
		fresh.value = response.accountString
		confirming.value = false
	} catch (error) {
		const code = errorCode(error)
		// The server may have committed the change before the answer was lost.
		rotateError.value = uncertain.has(code) ? t('identity.rotate.uncertain') : t(`errors.${code}`)
		rotateShake.value = true
		feedback('alert')
	} finally {
		rotating.value = false
	}
}

const leaving = ref(false)
async function leave() {
	leaving.value = true
	feedback('press')
	try {
		await signOut()
	} catch (error) {
		toast.add({ title: t('identity.account.signOutFailed'), description: t(`errors.${errorCode(error)}`), color: 'error', icon: 'i-lucide-octagon-x' })
	} finally {
		leaving.value = false
	}
}
</script>

<template>
	<div class="mx-auto w-full max-w-2xl space-y-6 px-4 py-10">
		<div>
			<p class="font-mono text-xs uppercase tracking-[0.3em] text-primary">{{ t('identity.account.kicker') }}</p>
			<h1 class="font-brand text-3xl uppercase tracking-widest text-highlighted">{{ t('identity.account.title') }}</h1>
		</div>

		<UCard>
			<template #header>
				<h2 class="font-brand text-lg uppercase tracking-widest">{{ t('identity.account.name') }}</h2>
			</template>
			<UForm :state="profile" :schema="profilePatch" class="space-y-4" @submit="save">
				<UFormField :label="t('identity.signup.name')" :help="t('identity.signup.nameHelp')" name="username" :error="nameError || undefined" required>
					<UInput v-model="profile.username" autocomplete="nickname" :maxlength="32" :readonly="saving" class="w-full" />
				</UFormField>
				<UFormField :label="t('identity.account.id')" :help="t('identity.account.idHelp')">
					<div class="flex items-center gap-2">
						<code class="min-w-0 flex-1 truncate rounded-sm bg-elevated px-2 py-1.5 font-mono text-sm">{{ user?.id }}</code>
						<UButton color="neutral" variant="outline" :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'" :label="copied ? t('common.copied') : t('common.copy')" @click="copy(user?.id ?? '')" />
					</div>
				</UFormField>
				<div class="flex items-center gap-4">
					<div :class="{ 'animate-nudge': nameShake }" @animationend="nameShake = false">
						<UButton type="submit" :label="t('identity.account.save')" :loading="saving" :disabled="unchanged" />
					</div>
					<AnimatePresence>
						<FxStamp v-if="saved" :label="t('identity.account.saved')" color="success" />
					</AnimatePresence>
				</div>
			</UForm>
		</UCard>

		<UCard>
			<template #header>
				<h2 class="font-brand text-lg uppercase tracking-widest">{{ t('identity.rotate.title') }}</h2>
			</template>
			<AccountStringReveal v-if="fresh" :value="fresh" :username="user?.username" :action="t('identity.rotate.done')" @continue="fresh = ''" />
			<div v-else class="space-y-4">
				<p class="text-sm text-muted">{{ t('identity.rotate.body') }}</p>
				<p v-if="rotateError && !confirming" role="alert" class="text-sm text-error">{{ rotateError }}</p>
				<UButton icon="i-lucide-key-round" :label="t('identity.rotate.open')" color="neutral" variant="outline" @click="openConfirm" />
			</div>
		</UCard>

		<UCard>
			<template #header>
				<h2 class="font-brand text-lg uppercase tracking-widest">{{ t('feedback.title') }}</h2>
			</template>
			<FeedbackSettings inline />
		</UCard>

		<UButton icon="i-lucide-log-out" :label="t('nav.signOut')" color="error" variant="soft" :loading="leaving" @click="leave" />

		<UModal v-model:open="confirming" :title="t('identity.rotate.confirmTitle')" :description="t('identity.rotate.confirmBody')" :dismissible="!rotating" :close="!rotating">
			<template #footer>
				<div class="flex w-full flex-col gap-3">
					<p v-if="rotateError" role="alert" class="text-sm text-error">{{ rotateError }}</p>
					<div class="flex flex-wrap justify-end gap-2">
						<UButton :label="t('common.cancel')" color="neutral" variant="ghost" :disabled="rotating" @click="confirming = false" />
						<div :class="{ 'animate-nudge': rotateShake }" @animationend="rotateShake = false">
							<UButton color="error" :aria-busy="rotating" :aria-label="rotating ? t('identity.rotate.pending') : undefined" @click="rotate">
								<FxScramble v-if="rotating" :placeholder="14" />
								<template v-else>{{ t('identity.rotate.confirm') }}</template>
							</UButton>
						</div>
					</div>
				</div>
			</template>
		</UModal>
	</div>
</template>
