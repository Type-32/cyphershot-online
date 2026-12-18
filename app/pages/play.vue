<script setup lang="ts">
import { motion } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'
import type { ErrorCode } from '#shared/errors'
import type { Mode } from '#shared/game'
import type { RoomView } from '#shared/rooms'

definePageMeta({ middleware: ['signin-if-session-invalid'] })

const { t } = useI18n()
useHead({ title: () => t('rooms.play.title') })
const toast = useToast()
const feedback = useFeedback()
const calm = useCalm()

const current = shallowRef<RoomView | null>(null)
// Start-up claims control and returns the current room in one request; later checks are plain reads.
async function loadCurrent() {
	current.value = await (controllerId() ? callApi<RoomView | null>('rooms/current') : takeControl().then(r => r.room)).catch(() => null)
}
onMounted(loadCurrent)

function fail(code: ErrorCode, retry?: () => void) {
	const resume = code === 'ALREADY_IN_ROOM' && current.value
	toast.add({
		title: t(`errors.${code}`),
		color: 'error',
		icon: 'i-lucide-octagon-alert',
		actions: resume
			? [{ label: t('rooms.resume.action'), to: `/room/${current.value!.code}` }]
			: retry ? [{ label: t('common.retry'), onClick: retry }] : undefined,
	})
}

// Create
const modes: { mode: Mode, icon: string }[] = [{ mode: 'classic', icon: 'i-lucide-swords' }, { mode: 'coop', icon: 'i-lucide-handshake' }]
const create = useCommand<RoomView>('rooms')
const creating = ref<Mode | null>(null)
const created = shallowRef<RoomView | null>(null)
const typed = ref(0)
const { pause: stopTyping, resume: startTyping } = useIntervalFn(() => {
	typed.value++
	feedback('key')
	if (typed.value >= (created.value?.code.length ?? 0)) stopTyping()
}, beat.touch, { immediate: false })

async function settle(view: RoomView | undefined) {
	creating.value = null
	if (view) {
		cacheRoom(view)
		created.value = view
		typed.value = calm.value ? view.code.length : 0
		if (!calm.value) startTyping()
		return
	}
	const code = create.code.value!
	if (code === 'ALREADY_IN_ROOM') await loadCurrent()
	fail(code, create.canRetry.value ? () => void create.retry().then(settle) : undefined)
}

async function createRoom(mode: Mode) {
	if (create.pending.value) return
	creating.value = mode
	feedback('press')
	await settle(await create.run({ mode }))
}

// Join
const pin = ref<string[]>([])
const join = useCommand<RoomView>('rooms/join')
const joinState = ref<'idle' | 'accepted' | 'rejected'>('idle')
const joinError = ref<ErrorCode | null>(null)
const pinField = useTemplateRef<HTMLElement>('pinField')

watch(() => pin.value.filter(Boolean).length, (now, before) => {
	if (now > before) feedback('key')
	if (now && joinState.value === 'idle') joinError.value = null
})

async function submit(value: string[]) {
	if (join.pending.value || joinState.value !== 'idle') return
	feedback('lock')
	const view = await join.run({ code: value.join('').toUpperCase() })
	if (view) {
		cacheRoom(view)
		joinState.value = 'accepted'
		feedback('stamp')
		await promiseTimeout(calm.value ? beat.touch : beat.minFlight)
		return navigateTo(`/room/${view.code}`)
	}
	const code = join.code.value!
	joinError.value = code
	if (code === 'ALREADY_IN_ROOM') await loadCurrent()
	joinState.value = 'rejected'
	feedback('miss')
	await promiseTimeout(beat.minFlight)
	pin.value = []
	joinState.value = 'idle'
	await nextTick()
	pinField.value?.querySelector('input')?.focus()
}
</script>

<template>
	<UContainer class="flex w-full max-w-3xl flex-col gap-8 py-8 sm:py-12">
		<h1 class="font-brand text-3xl uppercase tracking-widest text-highlighted">{{ t('rooms.play.heading') }}</h1>

		<AnimatePresence>
			<motion.div
				v-if="current && !created"
				:initial="{ opacity: 0, y: -12 }"
				:animate="{ opacity: 1, y: 0 }"
				:exit="{ opacity: 0 }"
				:transition="spring.snap"
			>
				<UAlert
					icon="i-lucide-door-open"
					color="primary"
					variant="subtle"
					:title="t('rooms.resume.title', { code: current.code })"
					:description="t('rooms.resume.description', { mode: t(`rooms.modes.${current.mode}`), status: t(`rooms.status.${current.status}`) })"
					:actions="[{ label: t('rooms.resume.action'), to: `/room/${current.code}`, trailingIcon: 'i-lucide-arrow-right' }]"
					:ui="{ title: 'font-mono' }"
				/>
			</motion.div>
		</AnimatePresence>

		<section class="flex flex-col gap-3" aria-labelledby="create-heading">
			<h2 id="create-heading" class="font-brand text-xl uppercase tracking-wider">{{ t('rooms.play.create') }}</h2>
			<AnimatePresence mode="wait">
				<motion.div
					v-if="created"
					key="created"
					class="dossier flex flex-col items-start gap-4 p-5 ring ring-default"
					:initial="{ opacity: 0, y: 12 }"
					:animate="{ opacity: 1, y: 0 }"
					:transition="spring.pop"
				>
					<p class="font-brand uppercase tracking-widest text-muted">{{ t('rooms.created.title') }}</p>
					<p class="font-mono text-5xl tracking-[0.3em] text-highlighted sm:text-6xl">
						<span class="sr-only">{{ created.code }}</span>
						<span aria-hidden="true">{{ created.code.slice(0, typed) }}</span><span v-if="typed < created.code.length" aria-hidden="true" class="animate-blink text-primary">_</span>
					</p>
					<template v-if="typed >= created.code.length">
						<p class="text-sm text-muted">{{ t('rooms.created.hint') }}</p>
						<div class="flex flex-wrap items-start gap-3">
							<LobbyCopyInvite :code="created.code" />
							<UButton :label="t('rooms.created.enter')" trailing-icon="i-lucide-arrow-right" :to="`/room/${created.code}`" autofocus />
						</div>
					</template>
				</motion.div>
				<motion.div v-else key="modes" class="grid gap-4 sm:grid-cols-2" :exit="{ opacity: 0, y: -8 }">
					<motion.button
						v-for="{ mode, icon } in modes"
						:key="mode"
						type="button"
						class="dossier flex flex-col items-start gap-2 p-5 text-left ring ring-default transition-colors hover:ring-primary focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed"
						:class="{ 'opacity-50': creating && creating !== mode, 'ring-primary': creating === mode }"
						:disabled="!!creating"
						:aria-busy="creating === mode"
						:while-hover="{ y: -4 }"
						:while-press="{ y: -6, scale: 1.02 }"
						:animate="creating === mode ? { y: -6 } : { y: 0 }"
						:transition="spring.snap"
						@click="createRoom(mode)"
					>
						<span class="flex w-full items-center justify-between">
							<UIcon :name="creating === mode ? 'i-lucide-loader-circle' : icon" class="size-7 text-primary" :class="{ 'animate-spin': creating === mode }" />
							<span class="font-mono text-xs uppercase tracking-widest text-muted">{{ t(`rooms.mode.${mode}.players`) }}</span>
						</span>
						<span class="font-brand text-2xl uppercase tracking-wider text-highlighted">{{ t(`rooms.modes.${mode}`) }}</span>
						<span class="text-sm text-muted">{{ creating === mode ? t('rooms.play.creating') : t(`rooms.mode.${mode}.body`) }}</span>
					</motion.button>
				</motion.div>
			</AnimatePresence>
		</section>

		<USeparator :label="t('rooms.play.or')" :ui="{ label: 'font-mono uppercase tracking-widest' }" />

		<section class="flex flex-col gap-3" aria-labelledby="join-heading">
			<h2 id="join-heading" class="font-brand text-xl uppercase tracking-wider">{{ t('rooms.play.join') }}</h2>
			<div ref="pinField">
				<UFormField
					:label="t('rooms.join.label')"
					:help="join.pending.value ? t('rooms.join.checking') : joinState === 'accepted' ? t('rooms.join.accepted') : t('rooms.join.hint')"
					:error="joinError ? t(`errors.${joinError}`) : false"
				>
					<UPinInput
						v-model="pin"
						:length="6"
						size="xl"
						placeholder="·"
						:disabled="join.pending.value || joinState !== 'idle'"
						class="pin"
						:class="{ 'pop': !calm, 'animate-breathe': join.pending.value, 'animate-nudge': joinState === 'rejected', 'accepted': joinState === 'accepted' }"
						:ui="{ base: 'size-12 text-2xl sm:size-14' }"
						@complete="submit"
					/>
				</UFormField>
			</div>
			<UButton
				v-if="joinError === 'ALREADY_IN_ROOM' && current"
				:label="t('rooms.resume.action')"
				:to="`/room/${current.code}`"
				variant="link"
				class="self-start"
			/>
		</section>
	</UContainer>
</template>

<style scoped>
/* Each cell pops once as it fills; keyframe time is a touch response (< beat.touch). */
@keyframes cell-pop {
	50% { transform: scale(1.15); }
}

.pin.pop :deep(input:not(:placeholder-shown)) {
	animation: cell-pop 110ms ease-out;
}

/* Accepted: cells ink amber left to right. */
.pin.accepted :deep(input) {
	background-color: var(--ui-primary);
	color: var(--ui-bg);
	opacity: 1;
	transition: background-color 120ms, color 120ms;
}

.pin.accepted :deep(input:nth-child(2)) { transition-delay: 70ms; }
.pin.accepted :deep(input:nth-child(3)) { transition-delay: 140ms; }
.pin.accepted :deep(input:nth-child(4)) { transition-delay: 210ms; }
.pin.accepted :deep(input:nth-child(5)) { transition-delay: 280ms; }
.pin.accepted :deep(input:nth-child(6)) { transition-delay: 350ms; }
</style>
