<script setup lang="ts">
import { motion } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'
import { seatCount } from '#shared/game'
import type { ErrorCode } from '#shared/errors'
import type { RoomView } from '#shared/rooms'

const props = defineProps<{ room: RoomView }>()

const { t } = useI18n()
const toast = useToast()
const feedback = useFeedback()
const calm = useCalm()
const { applyRoom, predict } = useRoomContext()
const { user } = useAuthSession()

const me = computed(() => props.room.members.find(m => m.userId === user.value?.id) ?? null)
const isHost = computed(() => !!user.value && props.room.hostId === user.value.id)
const seats = computed(() => Array.from({ length: seatCount(props.room.mode) }, (_, seat) => props.room.members.find(m => m.seat === seat) ?? null))
const sides = computed(() => props.room.mode === 'coop'
	? [{ team: 'coop' as const, seats: [0, 1] }]
	: [{ team: 'red' as const, seats: [0, 1] }, { team: 'blue' as const, seats: [2, 3] }])
const empty = computed(() => seats.value.filter(m => !m).length)
const unready = computed(() => seats.value.flatMap((m, seat) => m?.ready && m.online ? [] : [seat]))
const blocker = computed(() => empty.value ? t('rooms.lobby.needSeats', empty.value)
	: seats.value.some(m => !m?.online) ? t('rooms.lobby.needOnline')
	: unready.value.length ? t('rooms.lobby.needReady')
	: null)

const shaking = ref<number[]>([])
async function shake(list: number[]) {
	shaking.value = list
	await promiseTimeout(beat.minFlight)
	shaking.value = []
}

function fail(code: ErrorCode) {
	feedback('miss')
	toast.add({ title: t(`errors.${code}`), color: 'error', icon: 'i-lucide-octagon-alert' })
}

const command = (name: string) => () => `rooms/${props.room.id}/${name}`
// Seat and readiness show at once; a refusal undoes them.
const mine = (change: Partial<RoomView['members'][number]>) => predict(view => ({
	...view, members: view.members.map(m => m.userId === user.value?.id ? { ...m, ...change } : m),
}))
const seatCmd = useCommand<RoomView>(command('seat'), body => 'seat' in body && typeof body.seat === 'number' ? mine({ seat: body.seat, ready: false }) : undefined)
const readyCmd = useCommand<RoomView>(command('ready'), body => 'ready' in body ? mine({ ready: !!body.ready }) : undefined)
const startCmd = useCommand<RoomView>(() => command(props.room.gameId ? 'rematch' : 'start')())
const leaveCmd = useCommand<null>(command('leave'))

const taking = ref<number | 'random' | null>(null)
async function take(seat: number | 'random') {
	if (seatCmd.pending.value) return
	taking.value = seat
	feedback('press')
	const view = await seatCmd.run({ seat })
	taking.value = null
	if (view) {
		feedback('slide')
		return applyRoom(view)
	}
	if (seatCmd.code.value === 'SEAT_TAKEN' && seat !== 'random') void shake([seat])
	fail(seatCmd.code.value!)
}

async function toggleReady() {
	if (!me.value) return
	feedback('press')
	const view = await readyCmd.run({ ready: !me.value.ready })
	if (view) applyRoom(view)
	else fail(readyCmd.code.value!)
}

const charging = ref(false)
async function start() {
	if (charging.value || startCmd.pending.value) return
	charging.value = true
	feedback('lock')
	if (!calm.value) await promiseTimeout(beat.commit)
	const view = await startCmd.run()
	charging.value = false
	if (view) return applyRoom(view)
	if (startCmd.code.value === 'PLAYERS_NOT_READY') void shake(unready.value)
	fail(startCmd.code.value!)
}

async function leave() {
	feedback('press')
	await leaveCmd.run()
	if (leaveCmd.code.value) return fail(leaveCmd.code.value)
	await navigateTo('/play')
}
</script>

<template>
	<div class="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 p-4 sm:p-8">
		<header class="flex flex-wrap items-end justify-between gap-4">
			<div>
				<p class="font-mono text-xs uppercase tracking-widest text-muted">{{ t('rooms.lobby.code') }} · {{ t(`rooms.modes.${room.mode}`) }}</p>
				<h1 class="font-mono text-4xl tracking-[0.3em] text-highlighted sm:text-5xl">{{ room.code }}</h1>
			</div>
			<div class="flex flex-wrap items-start gap-2">
				<LobbyCopyInvite :code="room.code" />
				<UButton icon="i-lucide-log-out" :label="t('rooms.lobby.leave')" color="neutral" variant="ghost" :loading="leaveCmd.pending.value" @click="leave" />
			</div>
		</header>

		<div class="grid gap-6" :class="{ 'lg:grid-cols-2': room.mode === 'classic' }">
			<section v-for="side in sides" :key="side.team" :data-team="side.team" class="flex flex-col gap-3" :aria-label="t(`teams.${side.team}`)">
				<h2 class="flex items-center gap-2 font-brand uppercase tracking-widest text-(--team)">
					<span class="h-0.5 w-6 bg-(--team)" aria-hidden="true" />
					{{ t(`teams.${side.team}`) }}
				</h2>
				<div class="grid gap-3 sm:grid-cols-2">
					<LobbySeatCard
						v-for="seat in side.seats"
						:key="seat"
						:mode="room.mode"
						:seat="seat"
						:member="seats[seat] ?? null"
						:host="!!seats[seat] && seats[seat]!.userId === room.hostId"
						:mine="!!me && seats[seat]?.userId === me.userId"
						:taking="taking === seat"
						:disabled="seatCmd.pending.value"
						:shake="shaking.includes(seat)"
						@take="take(seat)"
					/>
				</div>
			</section>
		</div>

		<div class="flex flex-wrap items-center gap-3">
			<UButton
				v-if="me"
				:label="me.ready ? t('rooms.lobby.setUnready') : t('rooms.lobby.setReady')"
				:icon="me.ready ? 'i-lucide-rotate-ccw' : 'i-lucide-check'"
				:color="me.ready ? 'neutral' : 'primary'"
				:variant="me.ready ? 'outline' : 'solid'"
				:loading="readyCmd.pending.value"
				:disabled="seatCmd.pending.value"
				@click="toggleReady"
			/>
			<UButton
				icon="i-lucide-shuffle"
				:label="t('rooms.lobby.randomSeat')"
				color="neutral"
				variant="outline"
				:disabled="!empty || seatCmd.pending.value"
				:loading="taking === 'random'"
				@click="take('random')"
			/>
		</div>

		<div class="flex flex-col items-center gap-2 border-t border-dashed border-default pt-6 text-center">
			<motion.div
				v-if="isHost"
				class="rounded-(--ui-radius) ring-primary/40 transition-shadow"
				:class="{ 'ring-4': charging }"
				:animate="{ scale: charging ? 1.06 : 1 }"
				:transition="spring.snap"
			>
				<UButton
					size="xl"
					icon="i-lucide-play"
					:label="room.gameId ? t('rooms.lobby.rematch') : t('rooms.lobby.start')"
					:disabled="!!blocker"
					:loading="startCmd.pending.value"
					:class="{ 'animate-breathe': !blocker && !charging && !startCmd.pending.value }"
					aria-describedby="start-reason"
					@click="start"
				/>
			</motion.div>
			<p v-else class="animate-breathe font-brand uppercase tracking-widest text-muted">{{ t('rooms.lobby.waitingHost') }}</p>
			<p id="start-reason" class="text-sm text-muted" role="status">{{ blocker }}</p>
		</div>
	</div>
</template>
