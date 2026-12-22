<script setup lang="ts">
import { promiseTimeout } from '@vueuse/core'
import type { Point } from '#shared/game'
import type { BoardView, MatchView } from '#shared/rooms'
import { clientConfig, legacyConfig } from '#shared/settings'
import type { Tool } from '~/utils/seats'

// Development-only gallery: pushes fake views through the director so each Moment can be tuned in one tab.
if (!import.meta.dev) throw createError({ status: 404 })

type Playing = Extract<MatchView, { board: BoardView }>
type Board = { reject(): void }

const enemyFlag = { x: 1, y: 4 }
const clues = ['Ice cube', 'Wet paint', 'Fresh snow', 'Old leather']
let games = 0
let shots = 0
let attempts = 2
let pauses = 0

function initial(): Playing {
	return {
		id: `dev-${++games}`, roomId: 'dev', revision: 1, serverTime: Date.now(), seat: 1, config: clientConfig(legacyConfig),
		players: [0, 1, 2, 3].map(seat => ({ userId: `u${seat}`, username: `Agent ${seat}`, seat })),
		status: 'playing', warnAt: null, inactiveAt: null, pause: null,
		board: {
			mode: 'classic', phase: 'play', axes: { x: ['Cold', 'Hot'], y: ['Soft', 'Hard'] }, drawId: 1, accepted: [0, 1, 2, 3], replacing: [],
			round: 1, score: { red: 0, blue: 0 }, outcome: null, actions: ['guess'],
			attempts: [
				{ id: 1, lane: 0, phase: 'aiming', clue: clues[0]!, target: null, marks: [] },
				{ id: 2, lane: 1, phase: 'clue', clue: null, target: { x: 3, y: 2 }, marks: [] },
			],
			history: [],
		},
	}
}

const latest = shallowRef<MatchView | null>(initial())
const reconnects = ref(0)
const { presented, beat: current, queue, skip } = useDirector(latest, reconnects)
const log = ref<string[]>([])
watch(current, item => item && log.value.unshift(JSON.stringify(item)))

const mode = ref<'off' | 'aim' | 'plant'>('aim')
const skin = ref<'plain' | 'aerial' | 'map'>('aerial')
const tool = ref<Tool>('gun')
const impactMs = ref(legacyConfig.feel.impactMs)
const rejectNext = ref(false)
const pending = ref(false)
const attack = useTemplateRef<Board>('attack')
const defence = useTemplateRef<Board>('defence')

const view = computed(() => presented.value?.status === 'abandoned' ? null : presented.value as Playing | null)
const laneBeat = (lane: 0 | 1) => current.value && 'lane' in current.value && current.value.lane === lane ? current.value : null
const random = (): Point => ({ x: Math.floor(Math.random() * 6), y: Math.floor(Math.random() * 6) })

function push(change: (board: BoardView, game: Playing) => void) {
	if (latest.value?.status === 'abandoned' || !latest.value) return
	const game = structuredClone(toRaw(latest.value)) as Playing
	game.revision++
	game.config.feel.impactMs = impactMs.value
	change(game.board, game)
	latest.value = game
}

function shoot(lane: 0 | 1, guess: Point, hit: boolean) {
	push((board) => {
		const attempt = board.attempts[lane]!
		attempt.marks.push({ guess, hit })
		attempt.phase = 'resolved'
		board.history.push({ id: ++shots, lane, round: board.round, clue: attempt.clue, guess, hit })
		if (hit && 'red' in board.score) board.score[lane === 0 ? 'red' : 'blue']++
		if (hit && lane === 1) {
			attempt.target = null
			board.phase = 'replacement'
		}
	})
}

const missOf = (avoid: Point | null) => {
	let p = random()
	while (p.x === avoid?.x && p.y === avoid.y) p = random()
	return p
}

const actions = [
	{ label: 'Hit', run: () => shoot(0, enemyFlag, true) },
	{ label: 'Miss', run: () => shoot(0, missOf(enemyFlag), false) },
	{ label: 'Incoming hit', run: () => shoot(1, (latest.value as Playing).board.attempts[1]!.target ?? random(), true) },
	{ label: 'Incoming miss', run: () => shoot(1, missOf((latest.value as Playing).board.attempts[1]!.target), false) },
	{ label: 'Flag replaced', run: () => push((board) => {
		board.attempts[1]!.target = random()
		board.attempts[1]!.marks = []
		board.phase = 'play'
	}) },
	{ label: 'Clue arrived', run: () => push((board) => {
		Object.assign(board.attempts[0]!, { id: attempts += 2, phase: 'aiming', clue: clues[attempts % clues.length] })
	}) },
	{ label: 'Round advanced', run: () => push(board => void board.round++) },
	{ label: 'Pause / resume', run: () => push((_, game) => {
		game.pause = game.pause ? null : { id: ++pauses, showAt: Date.now(), missing: [{ seat: 2, reason: 'offline', deadline: Date.now() + 120_000 }], votes: [] }
	}) },
	{ label: 'Vote', run: () => push((_, game) => {
		if (game.pause) game.pause.votes = game.pause.votes.length ? [] : [1]
	}) },
	{ label: 'Finished', run: () => push((board, game) => {
		game.status = 'finished'
		board.phase = 'finished'
		board.outcome = 'red'
	}) },
	{ label: 'Hit + replace (batch)', run: () => {
		shoot(1, (latest.value as Playing).board.attempts[1]!.target ?? random(), true)
		push((board) => {
			board.attempts[1]!.target = random()
			board.attempts[1]!.marks = []
			board.round++
		})
	} },
]

async function command(board: Board | null, done: () => void) {
	pending.value = true
	await promiseTimeout(beat.minFlight)
	pending.value = false
	if (rejectNext.value) board?.reject()
	else done()
}

function onFire(point: Point) {
	void command(attack.value, () => shoot(0, point, point.x === enemyFlag.x && point.y === enemyFlag.y))
}

function onPlant(point: Point) {
	void command(defence.value, () => push((board) => {
		board.attempts[1]!.target = point
		board.attempts[1]!.marks = []
		board.phase = 'play'
	}))
}

onKeyStroke('s', () => skip())
</script>

<template>
	<UContainer class="flex flex-col gap-6 py-8">
		<div class="flex flex-wrap items-center gap-2">
			<UButton v-for="action in actions" :key="action.label" :label="action.label" color="neutral" variant="outline" size="sm" @click="action.run" />
		</div>
		<div class="flex flex-wrap items-center gap-4 text-sm">
			<UFieldGroup>
				<UButton v-for="item in (['off', 'aim', 'plant'] as const)" :key="item" :label="item" size="sm" :variant="mode === item ? 'solid' : 'outline'" @click="mode = item" />
			</UFieldGroup>
			<UFieldGroup>
				<UButton v-for="item in (['plain', 'aerial', 'map'] as const)" :key="item" :label="item" size="sm" :variant="skin === item ? 'solid' : 'outline'" @click="skin = item" />
			</UFieldGroup>
			<UFieldGroup>
				<UButton v-for="item in (['gun', 'bomber'] as const)" :key="item" :label="item" size="sm" :variant="tool === item ? 'solid' : 'outline'" @click="tool = item" />
			</UFieldGroup>
			<UInputNumber v-model="impactMs" :min="600" :max="6000" :step="100" size="sm" class="w-32" aria-label="Reveal length (ms)" />
			<USwitch v-model="rejectNext" label="Reject next command" />
			<UButton label="Skip beat (S)" size="sm" variant="ghost" @click="skip" />
			<UButton label="Reconnect" size="sm" variant="ghost" @click="reconnects++" />
			<UButton label="Reset" size="sm" variant="ghost" @click="latest = initial()" />
			<span class="font-mono text-muted">queue {{ queue }} · presented r{{ presented?.revision }} · latest r{{ latest?.revision }}</span>
		</div>

		<div v-if="view" class="grid gap-10 lg:grid-cols-2">
			<GameBoard
				ref="attack"
				title="Attack"
				:axes="view.board.axes"
				flag-team="blue"
				:marks="view.board.attempts[0]?.marks ?? []"
				perspective="attack"
				:skin="skin === 'plain' ? undefined : skin"
				:tool="tool"
				:scars="skin === 'aerial' ? view.board.history.filter(s => s.lane === 0) : undefined"
				:interactive="mode === 'aim' ? 'aim' : null"
				:disabled="view.board.attempts[0]?.phase !== 'aiming'"
				:pending="pending && mode === 'aim'"
				:beat="laneBeat(0)"
				@fire="onFire"
			/>
			<GameBoard
				ref="defence"
				title="Defence"
				:axes="view.board.axes"
				:target="view.board.attempts[1]?.target"
				flag-team="red"
				:marks="view.board.attempts[1]?.marks ?? []"
				perspective="defence"
				:skin="skin === 'map' ? 'map' : undefined"
				:interactive="mode === 'plant' && !view.board.attempts[1]?.target ? 'plant' : null"
				:pending="pending && mode === 'plant'"
				:beat="laneBeat(1)"
				@plant="onPlant"
			/>
		</div>

		<div class="grid gap-4 sm:grid-cols-2">
			<div class="flex flex-wrap gap-3">
				<GameAxisCard :key="`x-${games}`" :pair="['Cold', 'Hot']" axis="x" />
				<GameAxisCard :key="`y-${games}`" :pair="['Soft', 'Hard']" axis="y" :flash="rejectNext" />
			</div>
			<ol class="max-h-48 overflow-auto font-mono text-xs text-muted">
				<li v-for="(line, i) in log" :key="log.length - i">
					{{ line }}
				</li>
			</ol>
		</div>
	</UContainer>
</template>
