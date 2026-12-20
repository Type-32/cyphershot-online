import { GameError } from '../../../shared/errors'
import { isRowLetter, roles, seatCount, type GameCommand, type Lane, type Mode, type PlayerGameView, type Point, type Shot } from '../../../shared/game'
import { legacyConfig, type MatchConfig } from '../../../shared/settings'

type Random = (max: number) => number
interface Attempt {
	target: Point | null
	clue: string | null
	guess: Point | null
	marks: { guess: Point, hit: boolean }[]
}

export interface Rules {
	mode: Mode
	phase: PlayerGameView['phase']
	axes: PlayerGameView['axes']
	drawId: number
	accepted: number[]
	round: number
	lanes: [Attempt, Attempt]
	scores: [number, number]
	history: Shot[]
	outcome: PlayerGameView['outcome']
	/** The settings this match started with; absent on matches from before settings existed. */
	config?: MatchConfig
}

// A config copied by an older build may miss newer keys; those matches play on the original values for them.
export const configOf = (state: Rules): MatchConfig => state.config ? { ...legacyConfig, ...state.config } : legacyConfig

const lanes = [0, 1] as const

function roleFor(mode: Mode, seat: number) {
	const role = roles[mode][seat]
	if (!role || !Number.isInteger(seat)) throw new GameError('INVALID_ROLE')
	return role
}

function drawAxes(random: Random, cards: MatchConfig['cards']) {
	const x = random(cards.length)
	// Draw without replacement, including when a deterministic RNG always returns zero.
	const y = random(cards.length - 1)
	return { x: cards[x]!, y: cards[y < x ? y : y + 1]! }
}

function target(random: Random, size: number): Point {
	return { x: random(size), y: random(size) }
}

/** A new flag after a hit: any point but the one just found, so the move is always visible. */
function relocate(random: Random, old: Point, size: number): Point {
	const i = random(size * size - 1)
	const cell = i < old.y * size + old.x ? i : i + 1
	return { x: cell % size, y: Math.floor(cell / size) }
}

export function createRules(mode: Mode, random: Random, config: MatchConfig = legacyConfig): Rules {
	return {
		mode, phase: 'setup', axes: drawAxes(random, config.cards), drawId: 1, accepted: [], round: 0, config,
		lanes: [
			{ target: null, clue: null, guess: null, marks: [] },
			{ target: null, clue: null, guess: null, marks: [] }
		],
		scores: [0, 0], history: [], outcome: null
	}
}

function normalizeClue(input: string, axes: Rules['axes'], config: MatchConfig): string {
	const clue = input.normalize('NFKC').trim().replace(/\s+/gu, ' ')
	const lower = clue.toLowerCase()
	const words = lower.match(/\p{L}[\p{L}\p{M}]*/gu)
	if (!words || words.length > config.clueWords || clue.length > config.clueLength || /\p{N}/u.test(input) || /[\p{N}\p{C}]/u.test(clue)) {
		throw new GameError('INVALID_CLUE')
	}
	const endpoints = [...axes.x, ...axes.y].map(word => word.toLowerCase())
	// Check both sides of punctuation and also words disguised as e.g. "h.o.t".
	const joined = lower.replace(/[^\p{L}\p{M} ]/gu, '').split(' ')
	if (words.some(word => isRowLetter(word, config.grid) || endpoints.includes(word)) || joined.some(word => endpoints.includes(word))) {
		throw new GameError('INVALID_CLUE')
	}
	return clue
}

function canGuess(state: Rules, attempt: Attempt): boolean {
	return attempt.clue !== null && (state.mode === 'classic' || state.lanes.every(lane => lane.clue !== null))
}

export function actions(state: Rules, seat: number): GameCommand['type'][] {
	const role = roleFor(state.mode, seat)
	if (state.phase === 'setup') return state.accepted.includes(seat) ? ['redraw'] : ['redraw', 'accept']
	if (state.phase === 'replacement') {
		return role.guess !== null && !state.lanes[role.visible].target ? ['flag'] : []
	}
	if (state.phase !== 'play') return []
	if (role.clue !== null && !state.lanes[role.clue].clue) return ['clue']
	if (role.guess !== null) {
		const attempt = state.lanes[role.guess]
		if (!attempt.guess && canGuess(state, attempt)) return ['guess']
	}
	return []
}

function startRound(state: Rules) {
	state.phase = 'play'
	state.round++
	for (const attempt of state.lanes) {
		attempt.clue = null
		attempt.guess = null
	}
}

function attemptId(round: number, lane: Lane) {
	return (round - 1) * 2 + lane + 1
}

function resolve(state: Rules, lane: Lane) {
	const attempt = state.lanes[lane]
	const guess = attempt.guess!
	const hit = guess.x === attempt.target!.x && guess.y === attempt.target!.y
	if (hit) state.scores[lane]++
	attempt.marks = [...attempt.marks, { guess, hit }]
	state.history.push({ id: attemptId(state.round, lane), round: state.round, lane, clue: attempt.clue, guess, hit })
}

function finishRound(state: Rules, random: Random) {
	const [red, blue] = state.scores
	const { rounds, tiebreak } = configOf(state)
	if (state.round >= rounds) {
		if (state.mode === 'coop') state.outcome = 'coop'
		else if (red !== blue) state.outcome = red > blue ? 'red' : 'blue'
		// A tie after the last round gets one tiebreak round, if switched on; a tie after that is a draw.
		else if (!tiebreak || state.round > rounds) state.outcome = 'draw'
	}
	if (state.outcome) {
		state.phase = 'finished'
		return
	}

	for (const attempt of state.lanes) {
		if (!attempt.marks.at(-1)?.hit) continue
		if (state.mode === 'classic') {
			attempt.target = null
			state.phase = 'replacement'
		} else {
			attempt.target = relocate(random, attempt.target!, configOf(state).grid)
			attempt.marks = []
		}
	}
	if (state.phase !== 'replacement') startRound(state)
}

export function applyMove(state: Rules, seat: number, command: GameCommand, random: Random): void {
	const role = roleFor(state.mode, seat)
	if (state.outcome) throw new GameError('GAME_FINISHED')
	if ('drawId' in command) {
		if (command.drawId !== state.drawId) throw new GameError('STALE_ACTION')
		if (state.phase !== 'setup') throw new GameError('INVALID_PHASE')
		if (command.type === 'redraw') {
			state.axes = drawAxes(random, configOf(state).cards)
			state.drawId++
			state.accepted = []
			return
		}
		if (state.accepted.includes(seat)) throw new GameError('ALREADY_SUBMITTED')
		state.accepted = [...state.accepted, seat]
		if (state.accepted.length === seatCount(state.mode)) {
			for (const attempt of state.lanes) attempt.target = target(random, configOf(state).grid)
			startRound(state)
		}
		return
	}

	if (command.round !== state.round) throw new GameError('STALE_ACTION')
	if ('point' in command && Math.max(command.point.x, command.point.y) >= configOf(state).grid) throw new GameError('INVALID_COORDINATE')
	if (command.type === 'flag') {
		if (state.mode !== 'classic' || role.guess === null) throw new GameError('INVALID_ROLE')
		const defence = state.lanes[role.visible]
		if (state.phase !== 'replacement' || defence.target) throw new GameError('FLAG_PLACEMENT_DENIED')
		defence.target = command.point
		defence.marks = []
		if (state.lanes.every(attempt => attempt.target)) startRound(state)
		return
	}

	const lane = role[command.type]
	if (lane === null) throw new GameError('INVALID_ROLE')
	const attempt = state.lanes[lane]
	if (attempt[command.type] !== null) throw new GameError('ALREADY_SUBMITTED')
	if (state.phase !== 'play') throw new GameError('INVALID_PHASE')
	if (command.type === 'clue') {
		attempt.clue = normalizeClue(command.clue, state.axes, configOf(state))
		return
	}
	if (!canGuess(state, attempt)) throw new GameError('INVALID_PHASE')
	attempt.guess = command.point
	if (state.mode === 'classic') resolve(state, lane)
	if (!state.lanes.every(item => item.guess)) return
	if (state.mode === 'coop') for (const side of lanes) resolve(state, side)
	finishRound(state, random)
}

export function project(state: Rules, seat: number): PlayerGameView {
	const { mode, phase, axes, drawId, accepted, round, scores, outcome } = state
	const role = roleFor(mode, seat)
	const attempts: PlayerGameView['attempts'] = []
	const history: Shot[] = []
	if (phase !== 'setup') {
		for (const lane of lanes) {
			const attempt = state.lanes[lane]
			const released = canGuess(state, attempt)
			const resolved = attempt.guess && (mode === 'classic' || phase === 'finished')
			const own = lane === role.clue || lane === role.guess
			attempts.push({
				id: attemptId(round, lane), lane,
				phase: resolved ? 'resolved' : released ? 'aiming' : attempt.clue ? 'locked' : 'clue',
				clue: own && released ? attempt.clue : null,
				target: lane === role.visible ? attempt.target : null,
				marks: own || lane === role.visible ? attempt.marks : []
			})
		}
		for (const { id, lane, round, clue, guess, hit } of state.history) {
			const own = lane === role.clue || lane === role.guess
			if (own || lane === role.visible) history.push({ id, lane, round, clue: own ? clue : null, guess, hit })
		}
	}
	return {
		mode, phase, axes, drawId, accepted, round, outcome, attempts, history,
		score: mode === 'coop' ? { coop: scores[0] + scores[1] } : { red: scores[0], blue: scores[1] },
		actions: actions(state, seat),
		replacing: phase === 'replacement' ? lanes.filter(lane => !state.lanes[lane].target) : []
	}
}
