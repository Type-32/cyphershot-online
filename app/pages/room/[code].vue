<script setup lang="ts">
import { motion } from 'motion-v'
import type { ErrorCode } from '#shared/errors'
import type { RoomView } from '#shared/rooms'

definePageMeta({ layout: 'game', middleware: ['signin-if-session-invalid'] })

const route = useRoute()
const { t } = useI18n()
const code = computed(() => String(route.params.code).toUpperCase())
useHead({ title: () => t('rooms.room.title', { code: code.value }) })

const { room, game, error, elsewhere, reachable, enter } = useRoom(code)

/** Ended matches whose results this tab already left; kept across reloads (ids only, nothing private). */
const dismissed = useSessionStorage<string[]>('cyphershot:dismissed', [])
const showMatch = computed(() => !!game.value && (room.value?.status === 'playing' || !dismissed.value.includes(game.value.id)))
// Membership errors end the page; other refresh errors are transient while a room is shown.
// A player who quit is removed from the room but still sees the aborted match first.
const removedAfterQuit = computed(() => error.value === 'NOT_ROOM_MEMBER' && game.value?.status === 'abandoned' && !dismissed.value.includes(game.value.id))
const fatal = computed(() => error.value && !removedAfterQuit.value && (!room.value || error.value === 'NOT_ROOM_MEMBER' || error.value === 'ROOM_NOT_FOUND') ? error.value : null)

function dismiss() {
	// Only the latest match per room can be shown, so a short list is enough.
	if (game.value) dismissed.value = [...dismissed.value.slice(-19), game.value.id]
	if (error.value === 'NOT_ROOM_MEMBER') void navigateTo('/play')
}

const leaving = ref(false)
const leaveError = ref<ErrorCode | null>(null)
async function leaveElsewhere() {
	leaving.value = true
	leaveError.value = null
	try {
		const current = await callApi<RoomView | null>('rooms/current')
		if (current) await callApi(`rooms/${current.id}/leave`, { method: 'POST', body: { actionId: crypto.randomUUID() } })
		await enter()
	} catch (e) {
		leaveError.value = errorCode(e)
	} finally {
		leaving.value = false
	}
}
</script>

<template>
	<LayoutGroup>
		<AnimatePresence>
			<motion.div
				v-if="!reachable"
				key="offline"
				role="status"
				class="fixed inset-x-0 top-0 z-40 flex items-center justify-center gap-2 bg-warning px-3 py-1 font-mono text-xs uppercase tracking-widest text-inverted"
				:initial="{ y: '-100%' }"
				:animate="{ y: 0 }"
				:exit="{ y: '-100%' }"
				:transition="spring.snap"
			>
				<UIcon name="i-lucide-radio-tower" class="size-4 animate-breathe" aria-hidden="true" />
				{{ t('common.reconnecting') }}
			</motion.div>
		</AnimatePresence>

		<div v-if="fatal" class="grid flex-1 place-items-center p-4">
			<div class="dossier flex w-full max-w-md flex-col items-start gap-4 p-6 ring ring-default" role="alert">
				<p class="font-mono text-xs uppercase tracking-widest text-muted">{{ t('rooms.room.title', { code }) }}</p>
				<p class="font-brand text-xl text-highlighted">{{ t(`errors.${fatal}`) }}</p>
				<template v-if="fatal === 'ALREADY_IN_ROOM'">
					<UButton v-if="elsewhere" :label="t('rooms.room.goElsewhere', { code: elsewhere })" :to="`/room/${elsewhere}`" trailing-icon="i-lucide-arrow-right" />
					<UButton :label="t('rooms.room.leaveElsewhere')" icon="i-lucide-log-out" color="neutral" variant="outline" :loading="leaving" @click="leaveElsewhere" />
					<p v-if="leaveError" class="text-sm text-error">{{ t(`errors.${leaveError}`) }}</p>
				</template>
				<UButton
					v-else-if="fatal !== 'ROOM_NOT_FOUND' && fatal !== 'ROOM_FULL' && fatal !== 'NOT_ROOM_MEMBER'"
					:label="t('common.retry')"
					icon="i-lucide-refresh-cw"
					@click="enter"
				/>
				<UButton :label="t('rooms.room.back')" icon="i-lucide-arrow-left" to="/play" color="neutral" variant="ghost" />
			</div>
		</div>

		<div v-else-if="!room" class="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 sm:p-8" aria-busy="true" :aria-label="t('rooms.room.loading')">
			<USkeleton class="h-14 w-60" />
			<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
				<USkeleton v-for="n in 4" :key="n" class="h-36" />
			</div>
			<USkeleton class="mx-auto h-12 w-48" />
		</div>

		<AnimatePresence v-else mode="wait">
			<motion.div
				v-if="showMatch"
				key="match"
				class="flex flex-1 flex-col"
				:initial="{ opacity: 0 }"
				:animate="{ opacity: 1 }"
				:exit="{ opacity: 0 }"
			>
				<GameMatch @dismiss="dismiss" />
			</motion.div>
			<motion.div
				v-else
				key="lobby"
				class="flex flex-1 flex-col"
				:initial="{ opacity: 0, y: 24 }"
				:animate="{ opacity: 1, y: 0 }"
				:exit="{ opacity: 0, y: -12 }"
				:transition="spring.snap"
			>
				<LobbyRoom :room="room" />
			</motion.div>
		</AnimatePresence>
	</LayoutGroup>
</template>
