<script setup lang="ts">
import { motion, type AnimationOptions, type DOMKeyframesDefinition } from 'motion-v'
import { promiseTimeout } from '@vueuse/core'
import { coordinateLabel, rowLetters, type Point, type Shot } from '#shared/game'
import type { Team, Tool } from '~/utils/seats'

type Mark = { guess: Point, hit: boolean }

const props = withDefaults(defineProps<{
	axes: { x: readonly [string, string], y: readonly [string, string] }
	/** Points per side: this match's grid. */
	size?: number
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
	/** `map`: the informant's recon map, drawn on contour paper. `aerial`: the Agent's sight over a reconnaissance photograph. */
	skin?: 'map' | 'aerial'
	/** With `aerial`: the weapon whose sight frames the photograph and whose shots land on it. */
	tool?: Tool
	/** With `aerial`: every shot fired on this board this match. Their craters stay on the photograph. */
	scars?: readonly Shot[]
}>(), { size: 6, target: null, interactive: null, disabled: false, pending: false, beat: null, caption: true, tool: 'gun', scars: () => [] })

const emit = defineEmits<{ fire: [point: Point], plant: [point: Point] }>()

const { t } = useI18n()
const feedback = useFeedback()
const tone = useTone()
const calm = useCalm()
const [scope, animate] = useAnimate()
const field = useTemplateRef<HTMLElement>('field')

const lineStagger = 0.04 // s between grid lines drawing themselves
const hops = 4 // intersections the crosshair visits before landing on a new flag
const tilt = { speed: [-1200, 1200], angle: [-20, 20] } // drag velocity (px/s) → flag tilt (deg)
// Motion takes seconds; the `beat` prop shadows the token inside the template.
const draw = beat.commit / 1000
const pulse = beat.minFlight / 1000

const last = computed(() => props.size - 1)
const grid = computed(() => Array.from({ length: props.size }, (_, i) => i))
// Top row first, so tab order and reading order follow the drawing.
const points = computed(() => grid.value.toReversed().flatMap(y => grid.value.map(x => ({ x, y }))))
/** One grid step, in % of the field: the size of a point's click target. */
const cell = computed(() => `${100 / last.value}%`)
// On the aerial sight everything is placed through the scope's lens (utils/lens.ts), as the shader bends the photograph.
const lensK = computed(() => props.skin === 'aerial' ? lensStrength[props.tool] : 0)
/** A spot of the field (fractions from the top left) as CSS position, through the lens. */
function place(fx: number, fy: number) {
	const [x, y] = lensed(fx, fy, lensK.value)
	return { left: `${x * 100}%`, top: `${y * 100}%` }
}
// Grid lines bow with the lens: each drawn through 17 lensed points.
const lines = computed(() => grid.value.flatMap(i => [false, true].map((across) => {
	const points = Array.from({ length: 17 }, (_, s) => {
		const [x, y] = lensed(across ? s / 16 : i / last.value, across ? i / last.value : s / 16, lensK.value)
		return `${(x * 100).toFixed(2)} ${(y * 100).toFixed(2)}`
	})
	return `M${points.join('L')}`
})))
const same = (a?: Point | null, b?: Point | null) => !!a && !!b && a.x === b.x && a.y === b.y
/** Row letters and column numbers stand at the end of their own line, wherever the lens puts it. */
function rowAt(y: number) {
	const { left, top } = place(0, (last.value - y) / last.value)
	return { left: `calc(${left} - 0.5rem)`, top }
}
function columnAt(x: number) {
	const { left, top } = place(x / last.value, 1)
	return { left, top: `calc(${top} + 0.35rem)` }
}
/** A grid point as field fractions from the top left. */
const frac = (p: Point) => [p.x / last.value, (last.value - p.y) / last.value] as const
const pos = (p: Point) => place(...frac(p))
/** A grid point through the lens, in % of the field. */
const lensPoint = (p: Point) => lensed(...frac(p), lensK.value).map(v => v * 100) as [number, number]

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

// Impacts on the aerial photograph, in % of the field. A shell leaves one big crater; a stick of bombs
// leaves four small ones around the aim point, turned per point so neighbouring sticks differ.
type Crater = { dx: number, dy: number, big: boolean }
const stick: [number, number][] = [[0, 0], [-4.5, -2.5], [3.5, -4], [1.5, 4.5]]
function craters(p: Point): Crater[] {
	if (props.tool === 'gun') return [{ dx: 0, dy: 0, big: true }]
	const turn = (p.x + p.y) % 4
	return stick.map(([dx, dy]) => {
		for (let i = 0; i < turn; i++) [dx, dy] = [-dy, dx]
		return { dx, dy, big: false }
	})
}
const at = (p: Point, c: Crater) => place(frac(p)[0] + c.dx / 100, frac(p)[1] + c.dy / 100)
const lens = useTemplateRef<{ impact(x: number, y: number, strength?: number): void, flash(): void, look(x: number, y: number): void }>('lens')
/** A crater's spot as seen through the lens, on the scope's canvas (the board's square: the field spans 14–94 % across, 6–86 % down). */
function shake(p: Point, c: Crater, strength: number) {
	const [x, y] = lensed(frac(p)[0] + c.dx / 100, frac(p)[1] + c.dy / 100, lensK.value)
	lens.value?.impact(0.14 + 0.8 * x, 0.06 + 0.8 * y, strength)
}
/** The scope sways towards the pointer: -1–1 from the lens centre at (0.54, 0.46) of the board's square. */
function look(event: PointerEvent | null) {
	if (!aerial.value) return
	if (!event) return lens.value?.look(0, 0)
	const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
	lens.value?.look((event.clientX - box.left) / box.width * 2 - 1.08, (event.clientY - box.top) / box.height * 2 - 0.92)
}
let nextFx = 0
const bursts = ref<{ id: number, p: Point, c: Crater, smoke?: boolean }[]>([])
const bombs = ref<{ id: number, p: Point, c: Crater, delay: number }[]>([])
const shell = ref<Point | null>(null)
const aerial = computed(() => props.skin === 'aerial')
/** Grid labels: dim on paper, bright with a shadow on the photograph. */
const ink = computed(() => aerial.value ? 'text-white/85 [text-shadow:0_0_3px_rgb(0_0_0)]' : 'text-dimmed')

function burst(p: Point, c: Crater, smoke = false) {
	bursts.value = [...bursts.value, { id: nextFx++, p, c, smoke }]
}

/**
 * Craters on the photograph: every earlier shot of the match, then the ones landing in this reveal.
 * Keyed and shaped by point and repeat count, so a crater stays the same element (and its pencil note is
 * not drawn again) when the reveal's shot joins the history.
 */
const pits = computed(() => {
	if (!aerial.value) return []
	const seen = new Map<string, number>()
	return [...props.scars, ...ghosts.value].map(({ guess, hit }) => {
		const point = `${guess.x},${guess.y}`
		const repeat = seen.get(point) ?? 0
		seen.set(point, repeat + 1)
		return { key: `${point}#${repeat}`, guess, hit, seed: guess.x * 7 + guess.y * 13 + repeat * 31 }
	})
})
/** Where the pencil note goes: away from the nearest edge. */
const noteSide = (p: Point) => ({ right: p.x >= last.value - 1, below: p.y >= last.value - 1 })

/** The weapon's own delivery, before the mark lands: about a second. A hit burns on in smoke. */
async function strike(guess: Point, hit: boolean, over: () => boolean) {
	if (props.tool === 'gun') {
		feedback('cannon')
		lens.value?.flash()
		fx('[data-field]', { x: [0, -10, 8, -5, 0], y: [0, 6, -4, 2, 0] }, { duration: 0.35 })
		tone(500, 900, 420, 0.03)
		shell.value = guess
		await promiseTimeout(550)
		if (over()) return
		shell.value = null
		feedback('impact')
		burst(guess, craters(guess)[0]!)
		shake(guess, craters(guess)[0]!, hit ? 1.5 : 1)
		if (hit) burst(guess, craters(guess)[0]!, true)
		await promiseTimeout(250)
		return
	}
	tone(1100, 1700, 450, 0.05)
	bombs.value = craters(guess).map((c, i) => ({ id: nextFx++, p: guess, c, delay: i * 0.08 }))
	await promiseTimeout(1050)
	if (over()) return
	bombs.value = []
	for (const [i, c] of craters(guess).entries()) {
		setTimeout(() => {
			if (over()) return
			burst(guess, c)
			shake(guess, c, hit && i === 0 ? 1 : 0.55)
			if (i % 2 === 0) feedback('bombs')
		}, i * 110)
	}
	if (hit) {
		setTimeout(() => {
			if (!over()) burst(guess, { dx: 0, dy: 0, big: true }, true)
		}, 200)
	}
	await promiseTimeout(350)
}

const live = computed(() => !!props.interactive && !props.disabled && !props.pending)
const shownMarks = computed(() => [...props.marks, ...ghosts.value].map((mark, i) => ({ ...mark, i })).filter(mark => mark.i >= wiped.value))
const flagAt = computed(() => hopAt.value ? null : placed.value ?? props.target ?? (props.interactive === 'plant' ? pick.value : null))
const guides = computed(() => live.value && (hovering.value || focused.value))
const crossAt = computed(() => hopAt.value ?? (mood.value !== 'idle' || (live.value && (hovering.value || focused.value || pick.value)) ? cursor.value : null))

const dragX = useMotionValue(0)
const flagTilt = useTransform(useVelocity(dragX), tilt.speed, tilt.angle)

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
	// Through the lens: the spot under the pointer shows this point of the field.
	const [fx, fy] = unlensed((clientX - box.left) / box.width, (clientY - box.top) / box.height, lensK.value)
	const x = Math.round(fx * last.value)
	const y = last.value - Math.round(fy * last.value)
	return x >= 0 && x <= last.value && y >= 0 && y <= last.value ? { x, y } : null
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
	cursor.value = { x: Math.min(last.value, Math.max(0, cursor.value.x + step[0])), y: Math.min(last.value, Math.max(0, cursor.value.y + step[1])) }
	focusCursor()
}

function onPointerMove(event: PointerEvent) {
	look(event)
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

// One reveal plays at a time. A newer beat, a skip or leaving the page makes the running one `over()`.
let playing = 0
function begin() {
	const mine = ++playing
	return () => mine !== playing
}

/** Ends the running reveal where it is and takes its half-finished pieces off the board. */
function stop() {
	playing++
	shell.value = tracer.value = hopAt.value = null
	bombs.value = []
	fx('[data-wipe]', { scaleX: 0, opacity: 1 }, { duration: 0 })
}

/**
 * The board as a beat leaves it, however early it ended. `caughtUp`: the presented view already holds
 * what the beat showed, so nothing is added a second time.
 */
function settle(item: Beat, caughtUp: boolean) {
	if (item.type === 'flagReplaced' && !caughtUp) placed.value = item.point
	if (item.type !== 'shotResolved') return
	if (!caughtUp && !ghosts.value.includes(item.shot)) ghosts.value = [...ghosts.value, item.shot]
	if (item.shot.hit && props.perspective === 'defence') wiped.value = props.marks.length + ghosts.value.length
}

async function shotLanded(shot: Shot) {
	const { guess, hit } = shot
	const over = begin()
	if (props.perspective === 'attack') {
		cursor.value = guess
		if (aerial.value && !calm.value) await strike(guess, hit, over)
		if (over()) return
		if (hit && !calm.value) await promiseTimeout(beat.freeze)
		if (over()) return
		ghosts.value = [...ghosts.value, shot]
		feedback(hit ? 'hit' : 'miss')
		if (!hit) {
			mood.value = 'droop'
			return
		}
		shock.value = guess
		// On the photograph the crater and the pencil note say it; elsewhere the stamp does.
		stamp.value = !aerial.value
		if (!calm.value) fx('[data-field]', { x: [0, -6, 5, -3, 0] }, { duration: draw })
		return
	}
	if (!calm.value) {
		tracer.value = guess
		await promiseTimeout(beat.commit)
		if (over()) return
		tracer.value = null
	}
	ghosts.value = [...ghosts.value, shot]
	feedback(hit ? 'hit' : 'miss')
	if (!hit) {
		if (!calm.value) fx('[data-flag]', { rotate: [0, -14, 10, -6, 0] }, { duration: draw })
		return
	}
	await fx('[data-flag]', calm.value ? { opacity: 0 } : { rotate: 75, x: 28, y: -12, opacity: 0 }, { duration: draw })
	if (over()) return
	if (!calm.value) await fx('[data-wipe]', { scaleX: [0, 1] }, { duration: draw, ease: 'easeInOut' })
	if (over()) return
	wiped.value = props.marks.length + ghosts.value.length
	if (!calm.value) {
		await fx('[data-wipe]', { opacity: [1, 0] }, { duration: beat.touch / 1000 })
		fx('[data-wipe]', { scaleX: 0, opacity: 1 }, { duration: 0 })
	}
}

async function flagArrived(point: Point) {
	const over = begin()
	const mine = same(point, planted)
	planted = null
	if (!calm.value && !mine) {
		for (let i = 0; i < hops; i++) {
			hopAt.value = { x: Math.floor(Math.random() * props.size), y: Math.floor(Math.random() * props.size) }
			feedback('tick')
			await promiseTimeout(beat.touch * (1 + i / 3)) // each hop slower than the last
			if (over()) return
		}
		hopAt.value = point
		await promiseTimeout(beat.touch * 2)
		if (over()) return
		hopAt.value = null
	}
	placed.value = point
	feedback('press')
	await pushIn()
}

function wake() {
	fx('[data-field]', { opacity: [0.4, 1] }, { duration: draw })
	fx('[data-glow]', { opacity: [0, 1, 0] }, { duration: beat.moment / 1000 })
}

// Watched together: when a reveal's last beat ends, the presented view catches up in the same tick.
watch([() => props.beat, () => props.marks], ([item, marks], [before, old]) => {
	const caughtUp = marks !== old
	if (caughtUp) {
		ghosts.value = []
		if (marks.length < wiped.value) wiped.value = 0
	}
	if (item === before) return
	stop()
	if (before) settle(before, caughtUp)
	stamp.value = false
	if (mood.value === 'droop') mood.value = 'idle'
	if (item?.type === 'shotResolved') void shotLanded(item.shot)
	else if (item?.type === 'flagReplaced') void flagArrived(item.point)
	else if (item?.type === 'clueArrived') wake()
})
onBeforeUnmount(() => playing++)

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
		<div class="relative aspect-square w-full touch-manipulation select-none" :class="{ 'overflow-hidden rounded-md': aerial }" @pointermove="onPointerMove" @pointerleave="hovering = false; look(null)">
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
				<div v-if="skin === 'map'" class="recon pointer-events-none absolute -inset-[5%] rounded-sm ring-1 ring-default" aria-hidden="true" />
				<template v-else-if="aerial">
					<!-- The scope spans the whole board square (the field is inset 14 % / 6 % / 6 % / 14 %), so it moves with the field when it shakes. -->
					<GameScope ref="lens" :tool="tool" class="pointer-events-none absolute -top-[7.5%] -left-[17.5%] size-[125%]" />
					<template v-for="pit in pits" :key="pit.key">
						<GameCrater
							v-for="(c, n) in craters(pit.guess)"
							:key="n"
							:hit="pit.hit"
							:seed="pit.seed * 4 + n"
							class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
							:class="c.big ? (pit.hit ? 'size-[26%]' : 'size-[20%]') : n === 0 && pit.hit ? 'size-[11%]' : 'size-[9%]'"
							:style="at(pit.guess, c)"
						/>
					</template>
				</template>
				<div data-glow class="pointer-events-none absolute -inset-[5%] rounded-sm opacity-0 ring-2 ring-primary" />
				<svg
					viewBox="0 0 100 100"
					fill="none"
					stroke="currentColor"
					stroke-width="0.4"
					class="absolute inset-0 size-full overflow-visible"
					:class="[aerial ? 'text-white/70 [filter:drop-shadow(0_0_1px_rgb(0_0_0/0.9))]' : 'text-dimmed', { 'animate-breathe': disabled && !pending }]"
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
						<motion.line x1="0" :initial="false" :animate="{ y1: lensPoint(cursor)[1], x2: lensPoint(cursor)[0], y2: lensPoint(cursor)[1] }" :transition="spring.snap" />
						<motion.line y2="100" :initial="false" :animate="{ x1: lensPoint(cursor)[0], y1: lensPoint(cursor)[1], x2: lensPoint(cursor)[0] }" :transition="spring.snap" />
					</g>
					<motion.path
						v-if="tracer"
						:d="`M110 -20Q${(110 + frac(tracer)[0] * 100) / 2} -40 ${frac(tracer)[0] * 100} ${frac(tracer)[1] * 100}`"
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
					class="absolute -translate-x-full -translate-y-1/2 font-mono text-xs transition-colors"
					:class="guides && cursor.y === y ? 'text-primary' : ink"
					:style="rowAt(y)"
					aria-hidden="true"
				>{{ rowLetters[y] }}</span>
				<span
					v-for="x in grid"
					:key="`col-${x}`"
					class="absolute -translate-x-1/2 font-mono text-xs transition-colors"
					:class="guides && cursor.x === x ? 'text-primary' : ink"
					:style="columnAt(x)"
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
					class="group absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none"
					:class="live ? 'cursor-crosshair' : 'cursor-default'"
					:style="{ ...pos(p), width: cell, height: cell }"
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
					v-for="mark in aerial ? [] : shownMarks"
					:key="mark.i"
					class="pointer-events-none absolute size-[12%] -translate-x-1/2 -translate-y-1/2"
					:style="pos(mark.guess)"
				>
					<GameMark :kind="mark.hit ? 'hit' : 'miss'" class="size-full" />
				</div>

				<!-- The analyst's yellow pencil on the photograph: a hit is ringed and labelled, a miss crossed. -->
				<div
					v-for="pit in pits"
					:key="`note-${pit.key}`"
					class="pointer-events-none absolute size-[22%] -translate-x-1/2 -translate-y-1/2 text-primary"
					:style="pos(pit.guess)"
					aria-hidden="true"
				>
					<svg viewBox="0 0 100 100" class="absolute inset-0 size-full overflow-visible drop-shadow-[0_1px_1px_rgb(0_0_0/0.9)]" fill="none" stroke="currentColor" stroke-linecap="round">
						<template v-if="pit.hit">
							<motion.path
								d="M50 6 C78 4 96 24 94 50 C92 78 70 96 46 94 C20 92 4 72 7 46 C10 22 30 7 56 9"
								stroke-width="2.6"
								:initial="{ pathLength: 0 }"
								:animate="{ pathLength: 1 }"
								:transition="{ duration: 0.6, ease: 'easeInOut' }"
							/>
							<motion.path
								:d="noteSide(pit.guess).right ? 'M10 22 L-14 4' : 'M90 22 L114 4'"
								stroke-width="2"
								:initial="{ pathLength: 0 }"
								:animate="{ pathLength: 1 }"
								:transition="{ duration: 0.25, delay: 0.55 }"
							/>
						</template>
						<motion.path
							v-else
							d="M38 38 L62 62 M62 38 L38 62"
							stroke-width="2.4"
							:initial="{ pathLength: 0 }"
							:animate="{ pathLength: 1 }"
							:transition="{ duration: 0.35 }"
						/>
					</svg>
					<motion.span
						v-if="pit.hit"
						class="absolute font-hand text-xl font-bold whitespace-nowrap [text-shadow:0_1px_2px_rgb(0_0_0/0.9)] max-sm:text-base"
						:class="[noteSide(pit.guess).right ? 'right-[112%]' : 'left-[112%]', noteSide(pit.guess).below ? 'top-[40%]' : '-top-[18%]']"
						:initial="{ opacity: 0, x: noteSide(pit.guess).right ? 6 : -6 }"
						:animate="{ opacity: 1, x: 0 }"
						:transition="{ duration: 0.3, delay: 0.75 }"
					>{{ t('board.directHit') }}</motion.span>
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
						x: `${lensPoint(crossAt)[0] * 5}%`,
						y: `${lensPoint(crossAt)[1] * 5}%`,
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

				<template v-if="aerial">
					<!-- A shell flies away from the gun and shrinks into the distance; bombs fall away from the plane the same way. -->
					<motion.span
						v-if="shell"
						class="pointer-events-none absolute size-[3%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-900 shadow-[0_0_8px_rgb(255_200_120/0.9)]"
						:style="pos(shell)"
						:initial="{ y: '900%', scale: 2.4, opacity: 0 }"
						:animate="{ y: 0, scale: 0.5, opacity: 1 }"
						:transition="{ duration: 0.55, ease: 'easeIn' }"
						aria-hidden="true"
					/>
					<motion.span
						v-for="bomb in bombs"
						:key="bomb.id"
						class="pointer-events-none absolute h-[4.5%] w-[2.2%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-900 shadow-[0_0_6px_rgb(255_255_255/0.7)] ring-1 ring-white/80"
						:style="at(bomb.p, bomb.c)"
						:initial="{ y: '420%', scale: 3, opacity: 0 }"
						:animate="{ y: 0, scale: 0.6, opacity: 1 }"
						:transition="{ duration: 1, delay: bomb.delay, ease: 'easeIn' }"
						aria-hidden="true"
					/>
					<motion.span
						v-for="b in bursts"
						:key="b.id"
						class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
						:class="[b.smoke ? 'smoke size-[34%]' : 'burst', !b.smoke && (b.c.big ? 'size-[26%]' : 'size-[11%]')]"
						:style="at(b.p, b.c)"
						:initial="b.smoke ? { scale: 0.4, opacity: 0.9 } : { scale: 0.2, opacity: 1 }"
						:animate="b.smoke ? { scale: 2.2, opacity: 0, y: '-25%' } : { scale: 1.6, opacity: 0 }"
						:transition="{ duration: b.smoke ? 2 : 0.7, ease: 'easeOut' }"
						aria-hidden="true"
						@animation-complete="bursts = bursts.filter(item => item.id !== b.id)"
					/>
				</template>

				<div data-wipe class="paper pointer-events-none absolute -inset-[8%] origin-left" :style="{ transform: 'scaleX(0)' }" />
			</div>

			<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
				<AnimatePresence>
					<FxStamp v-if="stamp" :label="t('board.hit')" silent />
				</AnimatePresence>
			</div>
		</div>

		<!-- One pick marks a point and can still be moved; picking the marked point again confirms it. -->
		<div v-if="interactive" class="mt-3 flex items-center gap-4">
			<div v-if="interactive === 'plant'" class="dossier flex size-20 shrink-0 items-center justify-center rounded-sm" :aria-label="t('board.tray')" role="img">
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
			<p class="flex min-h-10 flex-1 items-center gap-2 font-mono text-xs uppercase tracking-widest" :class="pick ? 'text-primary' : 'text-muted'" role="status">
				<UIcon v-if="pick" :name="pending ? 'i-lucide-loader-circle' : interactive === 'aim' ? 'i-lucide-crosshair' : 'i-lucide-flag'" class="size-4 shrink-0" :class="pending ? 'animate-spin' : 'animate-breathe'" />
				{{ pick ? t(`board.${interactive}.${pending ? 'sending' : 'confirm'}`, { point: coordinateLabel(pick) }) : t(`board.${interactive}.hint`) }}
			</p>
		</div>
	</div>
</template>

<style scoped>
/* Recon map: paper with survey contour lines around two hills. */
.recon {
	background-color: var(--ui-bg-elevated);
	background-image:
		repeating-radial-gradient(ellipse 60% 45% at 28% 38%, transparent 0 21px, color-mix(in oklab, var(--ui-text) 6%, transparent) 21px 22px),
		repeating-radial-gradient(ellipse 50% 60% at 76% 72%, transparent 0 17px, color-mix(in oklab, var(--ui-text) 5%, transparent) 17px 18px),
		var(--grain);
}

/* A hit burns on: grey-black smoke drifting up off the crater. */
.smoke {
	background: radial-gradient(circle, rgb(20 20 20 / 0.85) 0 25%, rgb(70 70 70 / 0.55) 50%, transparent 72%);
}
.burst {
	background: radial-gradient(circle, rgb(255 250 220) 0 15%, rgb(255 170 60 / 0.9) 35%, rgb(120 60 30 / 0.5) 60%, transparent 72%);
}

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
