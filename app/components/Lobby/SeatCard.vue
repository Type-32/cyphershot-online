<script setup lang="ts">
import { motion } from 'motion-v'
import type { Mode } from '#shared/game'
import type { RoomView } from '#shared/rooms'

const props = defineProps<{
	mode: Mode
	seat: number
	member: RoomView['members'][number] | null
	host: boolean
	mine: boolean
	/** My seat request for this seat is in flight. */
	taking: boolean
	disabled: boolean
	shake: boolean
}>()
const emit = defineEmits<{ take: [] }>()

// Degrees an empty seat leans toward the pointer.
const maxTilt = 6
const flat = { rotateX: 0, rotateY: 0 }

const { t } = useI18n()
const calm = useCalm()
const mounted = useMounted()
const tilt = ref(flat)
const name = computed(() => t(`seats.${props.mode}.${props.seat}`))
const role = computed(() => {
	const { clue, guess } = seatRole(props.mode, props.seat)
	return clue === null ? 'agent' : guess === null ? 'informant' : 'partner'
})

function lean(event: PointerEvent) {
	if (props.member || props.disabled || calm.value || event.pointerType !== 'mouse') return
	const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
	tilt.value = {
		rotateX: (0.5 - (event.clientY - box.top) / box.height) * 2 * maxTilt,
		rotateY: ((event.clientX - box.left) / box.width - 0.5) * 2 * maxTilt,
	}
}
</script>

<template>
	<motion.div
		:layout-id="`seat-${seat}`"
		class="dossier flex flex-col gap-3 p-4 ring"
		:class="[mine ? 'ring-primary' : 'ring-default', { 'opacity-60': member && !member.online, 'animate-nudge': shake }]"
		:animate="{ ...(member ? flat : tilt), transformPerspective: 700 }"
		:while-press="member || disabled ? undefined : { y: -4, scale: 1.02 }"
		:transition="spring.snap"
		@pointermove="lean"
		@pointerleave="tilt = flat"
	>
		<div class="border-l-4 border-(--team) pl-2">
			<p class="font-brand uppercase tracking-wider text-highlighted">{{ name }}</p>
			<p class="text-xs text-muted">{{ t(`rooms.roles.${role}`) }}</p>
		</div>

		<div class="grid min-h-10 items-center">
			<AnimatePresence>
				<motion.div
					v-if="member"
					:key="member.userId"
					:layout-id="`member-${member.userId}`"
					class="col-start-1 row-start-1 flex min-w-0 flex-wrap items-center gap-2"
					:initial="{ opacity: 0, y: -24, rotate: -4 }"
					:animate="{ opacity: 1, y: 0, rotate: 0 }"
					:exit="{ opacity: 0, x: 32 }"
					:transition="spring.pop"
				>
					<span class="size-2.5 shrink-0 rounded-full" :class="member.online ? 'bg-success' : 'animate-blink bg-(--ui-text-dimmed)'" aria-hidden="true" />
					<span class="min-w-0 truncate font-medium text-highlighted">{{ member.username }}</span>
					<UBadge v-if="mine" :label="t('rooms.lobby.you')" size="sm" variant="subtle" />
					<UBadge v-if="host" icon="i-lucide-crown" :label="t('rooms.lobby.host')" size="sm" color="neutral" variant="outline" />
				</motion.div>
				<motion.button
					v-else
					key="empty"
					type="button"
					class="col-start-1 row-start-1 flex items-center gap-2 rounded-(--ui-radius) border border-dashed border-accented px-3 py-2 font-mono text-xs uppercase tracking-widest text-muted transition-colors hover:border-(--team) hover:text-highlighted focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
					:disabled="disabled"
					:aria-busy="taking"
					:aria-label="`${t('rooms.lobby.takeSeat')}: ${name}`"
					:initial="{ opacity: 0 }"
					:animate="{ opacity: 1 }"
					:exit="{ opacity: 0 }"
					@click="emit('take')"
				>
					<UIcon :name="taking ? 'i-lucide-loader-circle' : 'i-lucide-plus'" class="size-4" :class="{ 'animate-spin': taking }" />
					{{ taking ? t('rooms.lobby.taking') : t('rooms.lobby.takeSeat') }}
				</motion.button>
			</AnimatePresence>
		</div>

		<p v-if="member" class="font-mono text-xs uppercase tracking-wider text-muted">
			{{ member.online ? t('rooms.lobby.online') : t('rooms.lobby.offline') }} · {{ member.ready ? t('rooms.lobby.ready') : t('rooms.lobby.notReady') }}
		</p>
		<p v-else class="font-mono text-xs uppercase tracking-wider text-dimmed">{{ t('rooms.lobby.empty') }}</p>

		<div class="pointer-events-none absolute inset-0 flex items-center justify-end pr-4">
			<AnimatePresence :initial="false">
				<FxStamp v-if="member?.ready" :label="t('rooms.lobby.cleared')" :silent="!mounted" />
			</AnimatePresence>
		</div>
	</motion.div>
</template>
