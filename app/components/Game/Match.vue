<script setup lang="ts">
import { motion } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'
import { coordinateLabel, seatCount, type Lane, type Point, type Shot } from '#shared/game'
import type { MatchView } from '#shared/rooms'

type Spec = {
	key: 'aim' | 'own'
	lane: Lane
	title: string
	target: Point | null
	marks: { guess: Point, hit: boolean }[]
	perspective: 'attack' | 'defence'
	interactive: 'aim' | 'plant' | null
}

const emit = defineEmits<{ dismiss: [] }>()
const { t } = useI18n()
const feedback = useFeedback()
const { room, game, applyGame, refresh, reconnects } = useRoomContext()
const { presented, beat: current, skip } = useDirector(game, reconnects)

/** Latest view: drives controls. */
const live = computed(() => game.value && 'board' in game.value ? game.value : null)
/** Presented view: drives everything the director animates. */
const shown = computed(() => presented.value && 'board' in presented.value ? presented.value : null)
const aborted = computed(() => presented.value?.status === 'abandoned' ? presented.value : null)
const board = computed(() => shown.value?.board)
const mode = computed(() => board.value?.mode ?? room.value?.mode ?? 'classic')
const seat = computed(() => game.value?.seat ?? 0)
const role = computed(() => seatRole(mode.value, seat.value))
const actions = computed(() => live.value?.board.actions ?? [])
const attempt = (lane: Lane | null) => board.value?.attempts.find(a => a.lane === lane)
const seatName = (s: number) => game.value?.players.find(p => p.seat === s)?.username ?? t(`seats.${mode.value}.${s}`)

// Server clock: deadlines are absolute server times.
const offset = ref(0)
watch(game, (view) => {
	if (view) offset.value = view.serverTime - Date.now()
}, { immediate: true })
const now = useNow({ interval: 500 })
const serverNow = computed(() => now.value.getTime() + offset.value)

const paused = computed(() => !!live.value?.pause)
const pause = computed(() => {
	const p = live.value?.pause
	return p && serverNow.value >= p.showAt ? p : null
})
const warn = computed(() => {
	const v = live.value
	return !!v?.warnAt && !v.pause && v.status === 'playing' && serverNow.value >= v.warnAt
})
const warnLeft = computed(() => {
	const s = Math.max(0, Math.ceil(((live.value?.inactiveAt ?? 0) - serverNow.value) / 1000))
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
})

// Boards per role: Agents attack and defend, Informants watch the enemy flag, Co-op describes and guesses.
const specs = computed<Spec[]>(() => {
	const b = board.value
	if (!b) return []
	const r = role.value
	const coop = b.mode === 'coop'
	const own: Spec = {
		key: 'own',
		lane: r.visible,
		title: t(coop ? 'game.boards.clue' : r.guess === null ? 'game.boards.intel' : 'game.boards.defence'),
		target: attempt(r.visible)?.target ?? null,
		marks: attempt(r.visible)?.marks ?? [],
		perspective: !coop && r.guess === null ? 'attack' : 'defence',
		interactive: actions.value.includes('flag') ? 'plant' : null,
	}
	if (r.guess === null) return [own]
	const aim: Spec = {
		key: 'aim',
		lane: r.guess,
		title: t(coop ? 'game.boards.guess' : 'game.boards.attack'),
		target: null,
		marks: attempt(r.guess)?.marks ?? [],
		perspective: 'attack',
		interactive: actions.value.includes('guess') ? 'aim' : null,
	}
	return coop ? [own, aim] : [aim, own]
})
const laneBeat = (lane: Lane) => {
	const b = current.value
	return b && 'lane' in b && b.lane === lane ? b : null
}

// Phone: one board at a time; follow the board that needs me.
const wide = useMediaQuery('(min-width: 1024px)')
const tab = ref<Spec['key']>('aim')
watch(() => actions.value.includes('flag') ? 'own' : actions.value.includes('guess') ? 'aim' : null, (key) => {
	if (key) tab.value = key
}, { immediate: true })
// Co-op shows one board at a time: my target until my clue (or a new flag) is sent, then the board I
// guess on. A reveal shows the board it plays on.
const coopKey = computed<Spec['key']>(() => {
	const b = current.value
	if (b?.type === 'shotResolved' || b?.type === 'flagReplaced') return b.lane === role.value.guess ? 'aim' : 'own'
	return sending.value || actions.value.includes('clue') || actions.value.includes('flag') ? 'own' : 'aim'
})
const visible = computed(() => {
	if (mode.value === 'coop') return specs.value.filter(s => s.key === coopKey.value)
	return wide.value || specs.value.length < 2 ? specs.value : specs.value.filter(s => s.key === tab.value)
})

const handles: Partial<Record<Spec['key'], { reject(): void }>> = {}
function bind(key: Spec['key'], el: unknown) {
	handles[key] = (el ?? undefined) as { reject(): void } | undefined
}

// Board and clue commands; buttons use <GameAction>.
const command = (name: 'guess' | 'flag' | 'clue') => useCommand<MatchView>(() => `games/${game.value?.id}/${name}`)
type Command = ReturnType<typeof command>
const guess = command('guess')
const plant = command('flag')
const clue = command('clue')
const aiming = ref(false)

function settle(cmd: Command, view: MatchView | undefined, reverse?: () => void) {
	if (view) return applyGame(view)
	// Refused only because the match is paused: the input stays and is sent again when play resumes.
	if (cmd.held.value) return void refresh()
	reverse?.()
	// The match moved on: show the latest state.
	if (cmd.code.value === 'STALE_ACTION' || cmd.code.value === 'ALREADY_SUBMITTED') void refresh()
}

// Co-op hides my shot until my partner fires too; remember where I fired meanwhile.
const fired = ref<{ round: number, point: Point } | null>(null)
const lockedShot = computed(() => {
	const f = fired.value
	const resolved = board.value?.history.some(s => s.lane === role.value.guess && s.round === f?.round)
	return f && !resolved && board.value?.round === f.round ? coordinateLabel(f.point) : null
})

let aimedAt: Point | undefined
async function fire(request: Promise<MatchView | undefined>, point = aimedAt) {
	aimedAt = point
	aiming.value = true
	const [view] = await Promise.all([request, promiseTimeout(beat.minFlight)])
	aiming.value = false
	if (view && point) fired.value = { round: round(), point }
	settle(guess, view, () => handles.aim?.reject())
}

async function place(request: Promise<MatchView | undefined>) {
	settle(plant, await request, () => handles.own?.reject())
}

const slipAt = ref<number | null>(null)
const myClue = computed(() => live.value?.board.attempts.find(a => a.lane === role.value.clue))
/** My clue's sending ceremony is playing: the desk stays in view until it ends. */
const sending = ref(false)
// Classic: once the clue is both accepted and done transmitting, the slip flies to my Agent's chip.
let flight = { accepted: false, landed: false }
function fly() {
	if (!flight.accepted || !flight.landed || mode.value === 'coop') return
	flight = { accepted: false, landed: false }
	slipAt.value = game.value?.players.find(p => p.seat !== seat.value && seatRole(mode.value, p.seat).guess === role.value.clue)?.seat ?? null
	setTimeout(() => slipAt.value = null, beat.moment)
}
function transmitted() {
	sending.value = false
	flight.landed = true
	fly()
}
/** `landed`: no sending ceremony plays for this request (a retry or a resend). */
async function sendClue(request: Promise<MatchView | undefined>, landed = false) {
	flight = { accepted: false, landed }
	sending.value = !landed
	const view = await request
	// A refusal stops the ceremony, and the desk with it.
	if (!view) sending.value = false
	settle(clue, view)
	flight.accepted = !!view
	fly()
}
const round = () => live.value?.board.round ?? 0
resendOnResume(game, guess, () => fire(guess.retry()))
resendOnResume(game, plant, () => place(plant.retry()))
resendOnResume(game, clue, () => sendClue(clue.retry(), true))
const held = computed(() => guess.held.value || plant.held.value || clue.held.value)

// Who owes an action now: the HUD shows a thinking loop on their chip.
const owes = computed(() => {
	const v = live.value
	if (!v || v.status !== 'playing' || v.pause) return []
	const b = v.board
	const seats = Array.from({ length: seatCount(b.mode) }, (_, s) => s)
	if (b.phase === 'setup') return seats.filter(s => !b.accepted.includes(s))
	if (b.phase === 'replacement') return seats.filter(s => seatRole(b.mode, s).guess !== null && b.replacing.includes(seatRole(b.mode, s).visible))
	return seats.filter((s) => {
		const r = seatRole(b.mode, s)
		// Co-op keeps a fired lane 'aiming' until both fire; my own actions say whether I still owe.
		return b.attempts.some(a => (a.phase === 'clue' && a.lane === r.clue) || (a.phase === 'aiming' && a.lane === r.guess && (s !== v.seat || b.actions.includes('guess'))))
	})
})
const missing = computed(() => pause.value?.missing.map(m => m.seat) ?? [])
const returned = ref<number[]>([])
watch(() => live.value?.pause?.missing.map(m => m.seat) ?? [], (now, before) => {
	const back = before.filter(s => !now.includes(s))
	if (!back.length) return
	returned.value = back
	setTimeout(() => returned.value = [], beat.long)
})

// Record rows land as each reveal plays, before the director presents the whole batch.
const revealed = shallowRef<Shot[]>([])
watch(current, (b) => {
	if (b?.type === 'shotResolved') revealed.value = [...revealed.value, b.shot]
})
watch(presented, () => revealed.value = [])
const record = computed(() => {
	const history = board.value?.history ?? []
	return [...history, ...revealed.value.filter(s => !history.some(h => h.id === s.id))]
})

// Incoming clue for whoever guesses: slides in from the clue giver and decrypts.
const incoming = computed(() => role.value.guess === null ? undefined : attempt(role.value.guess))
const informant = computed(() => {
	const giver = game.value?.players.find(p => seatRole(mode.value, p.seat).clue === role.value.guess && p.seat !== seat.value)
	return giver ? seatName(giver.seat) : ''
})

// Agent station: my weapon this match, and no sight until my clue has come in and been read.
const tool = computed(() => role.value.guess === null || !game.value ? null : agentTool(game.value.id, role.value.guess))
const receiving = ref(false)
const sightHidden = computed(() => {
	const a = incoming.value
	return receiving.value || (!!a && (a.phase === 'clue' || a.phase === 'locked'))
})
/** The sight fills the screen. The same board moves there, so a marked point and fresh marks stay. */
const sighting = ref(false)
const scrollLock = useScrollLock(import.meta.client ? document.body : null)
watch(sightHidden, (hidden) => {
	if (hidden) sighting.value = false
})
watch(sighting, async (open) => {
	scrollLock.value = open
	if (!open) return
	await nextTick()
	document.querySelector<HTMLElement>('[data-sight] [data-x][tabindex="0"]')?.focus()
})
function closeSight(event: KeyboardEvent) {
	// Escape first drops a marked point; only an unhandled Escape leaves the sight.
	if (!event.defaultPrevented) sighting.value = false
}

const quitting = ref(false)

// Screen reader announcements.
const announcement = ref('')
watch(() => shown.value ? record.value.length : null, (n, before) => {
	if (n == null || before == null || n <= before) return
	announcement.value = record.value.slice(before).map(s => t('game.live.shot', {
		coordinate: coordinateLabel(s.guess),
		result: t(s.hit ? 'game.result.hit' : 'game.result.miss'),
	})).join(' ')
})
watch(() => incoming.value?.clue, (text, before) => {
	if (text && text !== before) announcement.value = t('game.live.clue', { clue: text })
})
watch(() => board.value?.round, (r, before) => {
	if (!r || before === undefined || r <= before) return
	feedback('round')
	announcement.value = r > 3 ? t('game.round.tiebreak') : t('game.round.of', { round: r })
})
watch(() => pause.value?.id, (id, before) => {
	if (id) {
		feedback('alert')
		const left = Math.min(...pause.value!.missing.map(m => m.deadline)) - serverNow.value
		announcement.value = t('game.live.paused', { seconds: Math.max(0, Math.ceil(left / 1000)) })
	} else if (before) {
		announcement.value = t('game.live.resumed')
	}
})
watch(() => presented.value?.status, (status) => {
	if (status === 'finished' && board.value) {
		const outcome = board.value.outcome
		announcement.value = outcome === 'draw' ? t('game.results.draw') : outcome === 'coop' ? t('game.results.complete') : t('game.results.wins', { team: t(`teams.${outcome}`) })
	} else if (status === 'abandoned') {
		announcement.value = t('game.aborted.title')
	}
})

const abortReason = computed(() => {
	const v = aborted.value
	if (!v) return ''
	return t(`game.aborted.reasons.${v.reason}`, { name: v.responsible === null ? '' : seatName(v.responsible) })
})

// Any playing beat is skippable with a click on the board area, Space or Escape.
onKeyStroke([' ', 'Escape'], (e) => {
	if (!current.value || (e.target as HTMLElement | null)?.closest('input, textarea, [contenteditable]')) return
	e.preventDefault()
	skip()
})
</script>

<template>
	<div class="flex flex-1 flex-col">
		<p class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement }}</p>

		<AnimatePresence mode="wait">
			<motion.section
				v-if="aborted"
				key="aborted"
				class="dossier mx-auto my-10 flex w-full max-w-lg flex-col items-center gap-5 p-8 text-center"
				:initial="{ scaleY: 0.1, opacity: 0 }"
				:animate="{ scaleY: 1, opacity: 1 }"
				:transition="spring.pop"
			>
				<FxStamp :label="t('game.aborted.title')" color="error" class="text-3xl!" />
				<p class="text-muted">{{ abortReason }}</p>
				<UButton icon="i-lucide-arrow-left" :label="t('game.results.lobby')" autofocus @click="emit('dismiss')" />
			</motion.section>

			<motion.div
				v-else-if="shown && board"
				key="match"
				class="flex flex-1 flex-col gap-4 p-3 lg:grid lg:grid-cols-[15rem_minmax(0,1fr)_18rem] lg:items-start lg:gap-6 lg:p-6"
				:exit="{ scaleY: 0, opacity: 0 }"
				:transition="spring.snap"
			>
				<GameHud :view="shown" :members="room?.members ?? []" :owes="owes" :missing="missing" :returned="returned" :slip-at="slipAt" @quit="quitting = true" />

				<div class="min-w-0 space-y-4">
					<AnimatePresence>
						<GamePauseOverlay v-if="pause && shown.status === 'playing'" :pause="pause" :seat="seat" :mode="mode" :players="shown.players" :server-now="serverNow" />
					</AnimatePresence>
					<p v-if="held" class="flex items-center gap-2 font-mono text-sm text-warning" role="status">
						<UIcon name="i-lucide-pause" />
						{{ t('game.pause.held') }}
					</p>
					<p v-if="warn" class="flex items-center gap-2 font-mono text-sm text-warning" role="timer">
						<UIcon name="i-lucide-timer" class="animate-breathe" />
						{{ t('game.inactive.warning', { time: warnLeft }) }}
					</p>

					<AnimatePresence mode="wait">
						<GameResults v-if="shown.status === 'finished'" key="results" :board="board" @dismiss="emit('dismiss')" />
						<GameSetup v-else-if="board.phase === 'setup'" key="setup" :board="board" :actions="actions" :seat="seat" :locked="paused" :warn="warn" />
						<motion.div
							v-else
							key="play"
							class="space-y-4"
							:initial="{ opacity: 0, scale: 0.96 }"
							:animate="{ opacity: 1, scale: 1 }"
							:exit="{ opacity: 0 }"
							:transition="spring.pop"
						>
							<AnimatePresence mode="wait">
								<!-- Keyed by attempt only: the receiver must see the clue arrive to print it. -->
								<GameReceiver
									v-if="incoming && tool && (mode !== 'coop' || coopKey === 'aim')"
									:key="incoming.id"
									:caption="mode === 'coop' ? t('game.clue.partner') : t('game.clue.from', { name: informant })"
									:clue="incoming.clue"
									:sealed="incoming.phase === 'locked' && !incoming.clue"
									:tool="tool"
									@receiving="(on: boolean) => receiving = on"
								/>
								<p v-else-if="incoming?.phase === 'locked'" key="arrived" class="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-primary" role="status">
									<UIcon name="i-lucide-mail" />
									{{ t('game.clue.arrived') }}
								</p>
							</AnimatePresence>

							<div v-if="mode !== 'coop' && visible.length < specs.length" role="tablist" class="flex border-b border-default">
								<button
									v-for="spec in specs"
									:key="spec.key"
									type="button"
									role="tab"
									:aria-selected="tab === spec.key"
									class="relative flex-1 px-3 py-2 font-brand text-sm uppercase tracking-widest focus-visible:outline-2 focus-visible:outline-primary"
									:class="tab === spec.key ? 'text-highlighted' : 'text-muted'"
									@click="tab = spec.key; feedback('tick')"
								>
									{{ spec.title }}
									<UIcon v-if="spec.interactive" name="i-lucide-circle-dot" class="ms-1 size-3 text-primary" />
									<motion.span v-if="tab === spec.key" layout-id="board-tab" class="absolute inset-x-0 -bottom-px h-0.5 bg-primary" :transition="spring.snap" />
								</button>
							</div>

							<div
								class="grid gap-4 transition-[filter] duration-500"
								:class="[{ grayscale: pause }, visible.length > 1 ? 'xl:grid-cols-2' : 'mx-auto w-full max-w-xl']"
								@click="current && skip()"
							>
								<!-- Hidden boards stay mounted: they keep their selection and the marks a reveal just drew. -->
								<div v-for="spec in specs" v-show="visible.includes(spec) && !(spec.key === 'aim' && sightHidden)" :key="spec.key" class="min-w-0 space-y-2" :class="{ 'animate-breathe': warn && spec.interactive }">
									<UButton
										v-if="spec.key === 'aim' && tool && !sighting"
										block
										color="neutral"
										variant="outline"
										:icon="tool === 'gun' ? 'i-lucide-scan-eye' : 'i-lucide-plane'"
										:label="t(`game.station.${tool}.open`)"
										@click.stop="sighting = true"
									/>
									<Teleport to="body" :disabled="!(spec.key === 'aim' && sighting)">
									<div
										:data-sight="spec.key === 'aim' && sighting ? '' : undefined"
										:role="spec.key === 'aim' && sighting ? 'dialog' : undefined"
										:aria-modal="spec.key === 'aim' && sighting ? 'true' : undefined"
										:aria-label="spec.key === 'aim' && sighting && tool ? t(`game.station.${tool}.open`) : undefined"
										:class="spec.key === 'aim' && sighting ? 'fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 overflow-auto bg-neutral-950 p-3 text-neutral-100' : 'space-y-2'"
										@keydown.esc="closeSight"
										@click="current && skip()"
									>
									<div v-if="spec.key === 'aim' && sighting" class="flex w-full max-w-[min(92vw,calc(100dvh-9rem))] items-center gap-3">
										<p class="min-w-0 flex-1 truncate font-brand text-lg"><span class="me-2 font-mono text-xs uppercase tracking-widest text-neutral-400">{{ t('game.station.clue') }}</span>{{ incoming?.clue }}</p>
										<UButton color="neutral" variant="outline" icon="i-lucide-x" :label="t('game.station.close')" @click.stop="sighting = false" />
									</div>
									<GameBoard
										:class="{ 'max-w-[min(92vw,calc(100dvh-9rem))]!': spec.key === 'aim' && sighting }"
										:ref="(el: unknown) => bind(spec.key, el)"
										:axes="board.axes"
										:target="spec.target"
										:flag-team="flagTeam(mode, spec.lane)"
										:marks="spec.marks"
										:perspective="spec.perspective"
										:interactive="spec.interactive"
										:disabled="paused || !!laneBeat(spec.lane)"
										:pending="spec.interactive === 'aim' ? aiming || guess.held.value : spec.interactive === 'plant' && (plant.pending.value || plant.held.value)"
										:beat="laneBeat(spec.lane)"
										:title="spec.title"
										:caption="mode === 'coop' || visible.length === specs.length"
										:skin="spec.lane === role.clue ? 'map' : spec.key === 'aim' && tool ? 'aerial' : undefined"
										:tool="tool ?? undefined"
										:scars="spec.key === 'aim' && tool ? board.history.filter(s => s.lane === spec.lane) : undefined"
										@fire="(point: Point) => fire(guess.run({ round: round(), point }), point)"
										@plant="(point: Point) => place(plant.run({ round: round(), point }))"
									/>
									<p v-if="spec.key === 'aim' && lockedShot" class="flex animate-breathe items-center gap-2 font-mono text-xs uppercase tracking-widest text-primary" role="status">
										<UIcon name="i-lucide-lock" />
										{{ t('game.boards.locked', { coordinate: lockedShot }) }}
									</p>
									<p v-if="spec.key === 'aim' && guess.code.value && !guess.held.value" role="alert" class="flex flex-wrap items-center gap-2 text-xs text-error">
										{{ t(`errors.${guess.code.value}`) }}
										<UButton v-if="guess.canRetry.value" size="xs" variant="link" color="error" :label="t('common.retry')" :loading="aiming" @click="fire(guess.retry())" />
									</p>
									<p v-if="spec.key === 'own' && plant.code.value && !plant.held.value" role="alert" class="flex flex-wrap items-center gap-2 text-xs text-error">
										{{ t(`errors.${plant.code.value}`) }}
										<UButton v-if="plant.canRetry.value" size="xs" variant="link" color="error" :label="t('common.retry')" :loading="plant.pending.value" @click="place(plant.retry())" />
									</p>
									<p v-if="spec.interactive === 'plant'" class="text-xs text-muted">{{ t('game.boards.plantHint') }}</p>
									</div>
									</Teleport>
								</div>
							</div>
						</motion.div>
					</AnimatePresence>
				</div>

				<div class="min-w-0 space-y-4">
					<GameClueComposer
						v-if="role.clue !== null && (board.phase === 'play' || board.phase === 'replacement') && shown.status === 'playing'"
						:axes="board.axes"
						:open="actions.includes('clue')"
						:phase="myClue?.phase"
						:clue="myClue?.clue ?? null"
						:pending="clue.pending.value || clue.held.value"
						:code="clue.held.value ? null : clue.code.value"
						:can-retry="clue.canRetry.value"
						:locked="paused"
						:warn="warn"
						:holding="slipAt !== null"
						@send="(text: string) => sendClue(clue.run({ round: round(), clue: text }))"
						@retry="sendClue(clue.retry(), true)"
						@transmitted="transmitted"
					/>
					<GameRecordLog v-if="wide" :history="record" :mode="mode" :seat="seat" :players="shown.players" />
					<UDrawer v-else :title="t('game.record.title')">
						<UButton block color="neutral" variant="outline" icon="i-lucide-scroll-text" :label="t('game.record.open', { count: record.length })" />
						<template #body>
							<GameRecordLog :history="record" :mode="mode" :seat="seat" :players="shown.players" />
						</template>
					</UDrawer>
				</div>
			</motion.div>
		</AnimatePresence>

		<UModal v-model:open="quitting" :title="t('game.quit.title')" :description="t('game.quit.body')">
			<template #footer="{ close }">
				<div class="flex w-full flex-wrap items-start justify-end gap-2">
					<UButton color="neutral" variant="outline" :label="t('common.cancel')" @click="close" />
					<GameAction command="quit" :body="{ confirm: true }" color="error" icon="i-lucide-door-open" :label="t('game.quit.confirm')" @done="quitting = false" />
				</div>
			</template>
		</UModal>
	</div>
</template>
