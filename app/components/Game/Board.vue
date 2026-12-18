<script setup lang="ts">
import { motion, type AnimationOptions, type DOMKeyframesDefinition } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'
import { coordinateLabel, type Point, type Shot } from '#shared/game'
import type { Team } from '~/utils/seats'

type Mark = { guess: Point, hit: boolean }

const props = withDefaults(defineProps<{
	axes: { x: readonly [string, string], y: readonly [string, string] }
	/** Flag to draw; null when this seat cannot see it. */
	target?: Point | null
	flagTeam: Team
	marks: readonly Mark[]
	/** Attack: my or my team's shots. Defence: incoming shots on the shown flag. */
	perspective: 'attack' | 'defence'
	interactive?: 'aim' | 'plant' | null
	disabled?: boolean
	pending?: boolean
	/** The director's current beat when it concerns this board's lane. */
	beat?: Beat | null
	title: string
	/** Show the title above the board; off when a tab already names it. */
	caption?: boolean
}>(), { target: null, interactive: null, disabled: false, pending: false, beat: null, caption: true })

const emit = defineEmits<{ fire: [point: Point], plant: [point: Point] }>()

const { t } = useI18n()
const feedback = useFeedback()
const calm = useCalm()
const [scope, animate] = useAnimate()
const field = useTemplateRef<HTMLElement>('field')

const lineStagger = 0.04 // s between grid lines drawing themselves
const hops = 4 // intersections the crosshair visits before landing on a new flag
const tilt = { speed: [-1200, 1200], angle: [-20, 20] } // drag velocity (px/s) → flag tilt (deg)
// Motion takes seconds; the `beat` prop shadows the token inside the template.
const draw = beat.commit / 1000
const pulse = beat.minFlight / 1000

const grid = [0, 1, 2, 3, 4, 5] as const
const points = [5, 4, 3, 2, 1, 0].flatMap(y => grid.map(x => ({ x, y })))
const lines = grid.flatMap(i => [`M${i * 20} 0V100`, `M0 ${i * 20}H100`])
const same = (a?: Point | null, b?: Point | null) => !!a && !!b && a.x === b.x && a.y === b.y
const pos = (p: Point) => ({ left: `${p.x * 20}%`, top: `${(5 - p.y) * 20}%` })

const cursor = ref<Point>({ x: 0, y: 0 })
/** Aim: the pinned point. Plant: where the flag was dropped, before confirming. */
const pick = ref<Point | null>(null)
const hovering = ref(false)
const focused = ref(false)
const mood = ref<'idle' | 'locked' | 'droop'>('idle')
const hopAt = ref<Point | null>(null)
// Beats play before the presented view catches up, so the board remembers what they showed.
const ghosts = ref<Mark[]>([])
const placed = ref<Point | null>(null)
const wiped = ref(0)
const tracer = ref<Point | null>(null)
const shock = ref<Point | null>(null)
const stamp = ref(false)
let planted: Point | null = null

const live = computed(() => !!props.interactive && !props.disabled && !props.pending)
const shownMarks = computed(() => [...props.marks, ...ghosts.value].map((mark, i) => ({ ...mark, i })).filter(mark => mark.i >= wiped.value))
const flagAt = computed(() => hopAt.value ? null : placed.value ?? props.target ?? (props.interactive === 'plant' ? pick.value : null))
const guides = computed(() => live.value && (hovering.value || focused.value))
const crossAt = computed(() => hopAt.value ?? (mood.value !== 'idle' || (live.value && (hovering.value || focused.value || pick.value)) ? cursor.value : null))

const dragX = useMotionValue(0)
const flagTilt = useTransform(useVelocity(dragX), tilt.speed, tilt.angle)

watch(() => props.marks, (marks) => {
	ghosts.value = []
	if (marks.length < wiped.value) wiped.value = 0
})
watch(() => props.target, () => placed.value = null)
watch(() => props.interactive, () => pick.value = null)
watch(() => props.pending, (now, was) => {
	if (now || !was) return
	pick.value = null
	mood.value = 'idle'
})

function label(p: Point) {
	const state = [coordinateLabel(p)]
	if (same(flagAt.value, p)) state.push(t('board.state.flag', { team: t(`teams.${props.flagTeam}`) }))
	const mark = shownMarks.value.findLast(item => same(item.guess, p))
	if (mark) state.push(t(mark.hit ? 'board.state.hit' : 'board.state.miss'))
	if (same(pick.value, p)) state.push(t(props.interactive === 'plant' ? 'board.state.dropped' : 'board.state.selected'))
	return state.join(', ')
}

/** Intersection under a viewport position, or null when it is off the board. */
function nearest(clientX: number, clientY: number): Point | null {
	const box = field.value?.getBoundingClientRect()
	if (!box) return null
	const x = Math.round((clientX - box.left) / box.width * 5)
	const y = 5 - Math.round((clientY - box.top) / box.height * 5)
	return x >= 0 && x <= 5 && y >= 0 && y <= 5 ? { x, y } : null
}

function fx(selector: string, keyframes: DOMKeyframesDefinition, options: AnimationOptions) {
	if (scope.value?.querySelector(selector)) return animate(selector, keyframes, options)
}

async function pushIn() {
	await nextTick()
	fx('[data-flag]', calm.value ? { opacity: [0, 1] } : { y: [-24, 0], scale: [1.2, 1], opacity: [0, 1] }, spring.pop)
}

function focusCursor() {
	field.value?.querySelector<HTMLElement>(`[data-x="${cursor.value.x}"][data-y="${cursor.value.y}"]`)?.focus()
}

function fire() {
	if (!pick.value || !live.value) return
	mood.value = 'locked'
	feedback('shot')
	emit('fire', pick.value)
}

function plant() {
	if (!pick.value || !live.value) return
	planted = pick.value
	feedback('lock')
	emit('plant', pick.value)
}

function drop(p: Point) {
	pick.value = p
	mood.value = 'idle'
	feedback('tick')
	if (props.interactive === 'plant') void pushIn()
}

function activate(p: Point) {
	cursor.value = p
	if (!live.value) return
	if (!same(pick.value, p)) return drop(p)
	if (props.interactive === 'aim') fire()
	else plant()
}

const steps: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }
function onKey(event: KeyboardEvent) {
	if (event.key === 'Escape' && pick.value && !props.pending) {
		event.preventDefault()
		pick.value = null
		return
	}
	const step = steps[event.key]
	if (!step) return
	event.preventDefault()
	cursor.value = { x: Math.min(5, Math.max(0, cursor.value.x + step[0])), y: Math.min(5, Math.max(0, cursor.value.y + step[1])) }
	focusCursor()
}

function onPointerMove(event: PointerEvent) {
	if (!live.value) return
	const p = nearest(event.clientX, event.clientY)
	hovering.value = !!p
	if (p && !same(p, cursor.value)) cursor.value = p
}

function onFocusOut(event: FocusEvent) {
	if (!field.value?.contains(event.relatedTarget as Node | null)) focused.value = false
}

function onDragEnd(event: PointerEvent) {
	const p = nearest(event.clientX, event.clientY)
	if (p && live.value) {
		cursor.value = p
		drop(p)
	}
}

async function shotLanded({ guess, hit }: Shot) {
	if (props.perspective === 'attack') {
		cursor.value = guess
		if (hit && !calm.value) await promiseTimeout(beat.freeze)
		ghosts.value = [...ghosts.value, { guess, hit }]
		feedback(hit ? 'hit' : 'miss')
		if (!hit) {
			mood.value = 'droop'
			return
		}
		shock.value = guess
		stamp.value = true
		if (!calm.value) fx('[data-field]', { x: [0, -6, 5, -3, 0] }, { duration: draw })
		return
	}
	if (!calm.value) {
		tracer.value = guess
		await promiseTimeout(beat.commit)
		tracer.value = null
	}
	ghosts.value = [...ghosts.value, { guess, hit }]
	feedback(hit ? 'hit' : 'miss')
	if (!hit) {
		if (!calm.value) fx('[data-flag]', { rotate: [0, -14, 10, -6, 0] }, { duration: draw })
		return
	}
	await fx('[data-flag]', calm.value ? { opacity: 0 } : { rotate: 75, x: 28, y: -12, opacity: 0 }, { duration: draw })
	if (!calm.value) await fx('[data-wipe]', { scaleX: [0, 1] }, { duration: draw, ease: 'easeInOut' })
	wiped.value = props.marks.length + ghosts.value.length
	if (!calm.value) {
		await fx('[data-wipe]', { opacity: [1, 0] }, { duration: beat.touch / 1000 })
		fx('[data-wipe]', { scaleX: 0, opacity: 1 }, { duration: 0 })
	}
}

async function flagArrived(point: Point) {
	if (!calm.value && !same(point, planted)) {
		for (let i = 0; i < hops; i++) {
			hopAt.value = { x: Math.floor(Math.random() * 6), y: Math.floor(Math.random() * 6) }
			feedback('tick')
			await promiseTimeout(beat.touch * (1 + i / 3)) // each hop slower than the last
		}
		hopAt.value = point
		await promiseTimeout(beat.touch * 2)
		hopAt.value = null
	}
	planted = null
	placed.value = point
	feedback('press')
	await pushIn()
}

function wake() {
	fx('[data-field]', { opacity: [0.4, 1] }, { duration: draw })
	fx('[data-glow]', { opacity: [0, 1, 0] }, { duration: beat.moment / 1000 })
}

watch(() => props.beat, (item) => {
	stamp.value = false
	if (mood.value === 'droop') mood.value = 'idle'
	if (item?.type === 'shotResolved') void shotLanded(item.shot)
	else if (item?.type === 'flagReplaced') void flagArrived(item.point)
	else if (item?.type === 'clueArrived') wake()
})

defineExpose({
	/** The last command failed: the pin lifts off or the flag returns to the tray, and the board flickers once. */
	reject() {
		pick.value = null
		mood.value = 'idle'
		planted = null
		feedback('alert')
		fx('[data-field]', { opacity: [1, 0.3, 1] }, { duration: draw })
	},
})
</script>

<template>
	<div ref="scope" class="w-full max-w-[560px]">
		<p v-if="caption" class="mb-2 font-brand text-sm tracking-widest text-muted uppercase">
			{{ title }}
		</p>
		<div class="relative aspect-square w-full touch-manipulation select-none" @pointermove="onPointerMove" @pointerleave="hovering = false">
			<div
				ref="field"
				data-field
				role="group"
				:aria-label="title"
				class="absolute top-[6%] right-[6%] bottom-[14%] left-[14%]"
				@keydown="onKey"
				@focusin="focused = true"
				@focusout="onFocusOut"
			>
				<div data-glow class="pointer-events-none absolute -inset-[5%] rounded-sm opacity-0 ring-2 ring-primary" />
				<svg
					viewBox="0 0 100 100"
					fill="none"
					stroke="currentColor"
					stroke-width="0.4"
					class="absolute inset-0 size-full overflow-visible text-dimmed"
					:class="{ 'animate-breathe': disabled && !pending }"
					aria-hidden="true"
				>
					<motion.path
						v-for="(d, i) in lines"
						:key="d"
						:d="d"
						:initial="{ pathLength: 0 }"
						:animate="{ pathLength: 1 }"
						:transition="{ duration: draw, delay: i * lineStagger, ease: 'easeOut' }"
					/>
					<g v-if="guides" class="text-primary/60" stroke-dasharray="1.5 1.5">
						<motion.line x1="0" :initial="false" :animate="{ y1: (5 - cursor.y) * 20, x2: cursor.x * 20, y2: (5 - cursor.y) * 20 }" :transition="spring.snap" />
						<motion.line y2="100" :initial="false" :animate="{ x1: cursor.x * 20, y1: (5 - cursor.y) * 20, x2: cursor.x * 20 }" :transition="spring.snap" />
					</g>
					<motion.path
						v-if="tracer"
						:d="`M110 -20Q${(110 + tracer.x * 20) / 2} -40 ${tracer.x * 20} ${(5 - tracer.y) * 20}`"
						class="text-highlighted"
						stroke-width="0.8"
						stroke-linecap="round"
						:initial="{ pathLength: 0 }"
						:animate="{ pathLength: 1 }"
						:transition="{ duration: draw, ease: 'easeIn' }"
					/>
				</svg>

				<span
					v-for="y in grid"
					:key="`row-${y}`"
					class="absolute right-[calc(100%+0.5rem)] -translate-y-1/2 font-mono text-xs transition-colors"
					:class="guides && cursor.y === y ? 'text-primary' : 'text-dimmed'"
					:style="{ top: `${(5 - y) * 20}%` }"
					aria-hidden="true"
				>{{ 'ABCDEF'[y] }}</span>
				<span
					v-for="x in grid"
					:key="`col-${x}`"
					class="absolute top-[calc(100%+0.35rem)] -translate-x-1/2 font-mono text-xs transition-colors"
					:class="guides && cursor.x === x ? 'text-primary' : 'text-dimmed'"
					:style="{ left: `${x * 20}%` }"
					aria-hidden="true"
				>{{ x + 1 }}</span>
				<span class="axis-word absolute right-[calc(100%+1.6rem)] bottom-0">{{ axes.y[0] }}</span>
				<span class="axis-word absolute top-0 right-[calc(100%+1.6rem)]">{{ axes.y[1] }} →</span>
				<span class="absolute top-[calc(100%+1.5rem)] left-0 font-brand text-xs text-muted">{{ axes.x[0] }}</span>
				<span class="absolute top-[calc(100%+1.5rem)] right-0 font-brand text-xs text-muted">{{ axes.x[1] }} →</span>

				<button
					v-for="p in points"
					:key="`${p.x}-${p.y}`"
					type="button"
					class="group absolute flex size-[20%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none"
					:class="live ? 'cursor-crosshair' : 'cursor-default'"
					:style="pos(p)"
					:data-x="p.x"
					:data-y="p.y"
					:tabindex="same(p, cursor) ? 0 : -1"
					:aria-label="label(p)"
					:aria-pressed="interactive ? same(pick, p) : undefined"
					:aria-disabled="!live"
					@click="activate(p)"
				>
					<span class="size-1.5 rounded-full bg-accented transition-transform group-hover:scale-150 group-focus-visible:scale-150 group-focus-visible:bg-primary group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-primary" />
				</button>

				<div
					v-for="mark in shownMarks"
					:key="mark.i"
					class="pointer-events-none absolute size-[12%] -translate-x-1/2 -translate-y-1/2"
					:style="pos(mark.guess)"
				>
					<GameMark :kind="mark.hit ? 'hit' : 'miss'" class="size-full" />
				</div>

				<div v-if="flagAt" :key="`${flagAt.x}-${flagAt.y}`" class="pointer-events-none absolute" :style="pos(flagAt)">
					<GameMark v-if="!shownMarks.length && !pick" kind="ring" class="absolute size-14 -translate-x-1/2 -translate-y-1/2 opacity-70 max-sm:size-10" />
					<div class="absolute bottom-0 w-9 -translate-x-1/2 max-sm:w-7" :class="{ 'opacity-60': same(pick, flagAt) }">
						<div data-flag class="origin-bottom">
							<GameFlag :team="flagTeam" />
						</div>
					</div>
				</div>

				<AnimatePresence>
					<motion.div
						v-if="interactive === 'aim' && pick"
						:key="`pin-${pick.x}-${pick.y}`"
						class="pointer-events-none absolute"
						:style="pos(pick)"
						:initial="{ y: -24, opacity: 0 }"
						:animate="{ y: 0, opacity: 1 }"
						:exit="{ y: -24, opacity: 0 }"
						:transition="spring.pop"
					>
						<UIcon name="i-lucide-map-pin" class="absolute bottom-0 size-7 -translate-x-1/2 text-primary" />
						<motion.span
							v-if="pending"
							class="absolute size-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary"
							:initial="{ scale: 0.5, opacity: 0.8 }"
							:animate="{ scale: 1.8, opacity: 0 }"
							:transition="{ duration: pulse, repeat: Infinity }"
						/>
					</motion.div>
				</AnimatePresence>

				<motion.span
					v-if="shock"
					:key="`shock-${shock.x}-${shock.y}`"
					class="pointer-events-none absolute size-[20%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary"
					:style="pos(shock)"
					:initial="{ scale: 0.2, opacity: 1 }"
					:animate="{ scale: 3, opacity: 0 }"
					:transition="{ duration: draw, ease: 'easeOut' }"
					@animation-complete="shock = null"
				/>

				<motion.div
					v-if="crossAt"
					class="pointer-events-none absolute -top-[10%] -left-[10%] size-[20%] text-primary"
					:initial="false"
					:animate="{
						x: `${crossAt.x * 100}%`,
						y: `${(5 - crossAt.y) * 100}%`,
						scale: mood === 'locked' ? 0.6 : mood === 'droop' ? 0.85 : 1,
						rotate: mood === 'droop' ? 12 : 0,
						opacity: mood === 'droop' ? 0.45 : 1,
					}"
					:transition="spring.snap"
				>
					<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" class="size-full" aria-hidden="true">
						<circle cx="12" cy="12" r="5" />
						<path d="M12 3v5M12 16v5M3 12h5M16 12h5" />
					</svg>
				</motion.div>

				<div data-wipe class="paper pointer-events-none absolute -inset-[8%] origin-left" :style="{ transform: 'scaleX(0)' }" />
			</div>

			<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
				<AnimatePresence>
					<FxStamp v-if="stamp" :label="t('board.hit')" silent />
				</AnimatePresence>
			</div>
		</div>

		<div v-if="interactive === 'aim'" class="mt-3 flex flex-col gap-2">
			<UButton
				size="xl"
				block
				icon="i-lucide-crosshair"
				:label="pick ? t('board.fireAt', { point: coordinateLabel(pick) }) : t('board.fire')"
				:disabled="!pick || disabled"
				:loading="pending"
				@click="fire"
			/>
			<p class="text-xs text-muted">
				{{ t('board.aimHint') }}
			</p>
		</div>
		<div v-else-if="interactive === 'plant'" class="mt-3 flex items-center gap-4">
			<div class="dossier flex size-20 shrink-0 items-center justify-center rounded-sm" :aria-label="t('board.tray')" role="img">
				<motion.div
					v-if="!pick"
					class="w-10 cursor-grab touch-none active:cursor-grabbing"
					:drag="live"
					drag-snap-to-origin
					:while-drag="{ scale: 1.2 }"
					:style="{ x: dragX, rotate: flagTilt }"
					:initial="{ y: -20, opacity: 0 }"
					:animate="{ y: 0, opacity: 1 }"
					:transition="spring.pop"
					@drag-end="onDragEnd"
				>
					<GameFlag :team="flagTeam" />
				</motion.div>
			</div>
			<div class="flex flex-1 flex-col gap-2">
				<UButton
					size="xl"
					block
					icon="i-lucide-flag"
					:label="pick ? t('board.plantAt', { point: coordinateLabel(pick) }) : t('board.plant')"
					:disabled="!pick || disabled"
					:loading="pending"
					@click="plant"
				/>
				<p class="text-xs text-muted">
					{{ t('board.plantHint') }}
				</p>
			</div>
		</div>
	</div>
</template>

<style scoped>
/* Y-axis words run bottom-to-top along the left edge. */
.axis-word {
	writing-mode: vertical-rl;
	text-orientation: sideways;
	rotate: 180deg;
	font-family: var(--font-brand);
	font-size: var(--text-xs);
	color: var(--ui-text-muted);
}
</style>
