import { expect, test } from 'bun:test'
import type { BoardView, MatchView } from '../shared/rooms'
import type { Shot } from '../shared/game'
import { diffViews } from '../app/utils/beats'
import { clientConfig, legacyConfig } from '../shared/settings'

type Playing = Extract<MatchView, { board: BoardView }>
type Attempt = BoardView['attempts'][number]

function attempt(lane: 0 | 1, extra: Partial<Attempt> = {}): Attempt {
	return { id: lane + 1, lane, phase: 'clue', clue: null, target: null, marks: [], ...extra }
}

function view(board: Partial<BoardView> = {}, extra: Partial<Playing> = {}): Playing {
	return {
		id: 'g1', roomId: 'r1', revision: 1, serverTime: 0, players: [], seat: 1, config: clientConfig(legacyConfig),
		status: 'playing', warnAt: null, inactiveAt: null, pause: null,
		board: {
			mode: 'classic', phase: 'play', axes: { x: ['Cold', 'Hot'], y: ['Soft', 'Hard'] }, drawId: 1, accepted: [0, 1, 2, 3], replacing: [],
			round: 1, score: { red: 0, blue: 0 }, outcome: null, actions: [],
			attempts: [attempt(0, { phase: 'aiming', clue: 'Ice' }), attempt(1, { target: { x: 2, y: 2 } })], history: [],
			...board,
		},
		...extra,
	}
}

const shot = (id: number, lane: 0 | 1, hit: boolean, round = 1): Shot => ({ id, lane, round, clue: null, guess: { x: id, y: 0 }, hit })

test('unchanged view and different games produce nothing', () => {
	expect(diffViews(view(), view())).toEqual([])
	expect(diffViews(view(), { ...view({ history: [shot(1, 0, true)] }), id: 'g2' })).toEqual([])
})

test('one shot', () => {
	const next = view({ history: [shot(1, 0, false)] })
	expect(diffViews(view(), next)).toEqual([{ type: 'shotResolved', lane: 0, shot: shot(1, 0, false) }])
})

test('two simultaneous shots in Co-op play my lane first', () => {
	const coop = { mode: 'coop', score: { coop: 0 } } as const
	// In Co-op seat 0 guesses lane 1 and seat 1 guesses lane 0.
	const next = view({ ...coop, history: [shot(1, 0, false), shot(2, 1, true)] }, { seat: 0 })
	expect(diffViews(view(coop, { seat: 0 }), next).map(beat => beat.type === 'shotResolved' && beat.lane)).toEqual([1, 0])
	expect(diffViews(view(coop), { ...next, seat: 1 }).map(beat => beat.type === 'shotResolved' && beat.lane)).toEqual([0, 1])
})

test('hit followed by replacement', () => {
	const hit = view({ phase: 'replacement', history: [shot(2, 1, true)], attempts: [attempt(0), attempt(1, { phase: 'resolved' })] })
	const before = view({ attempts: [attempt(0), attempt(1, { phase: 'aiming', target: { x: 2, y: 2 } })] })
	expect(diffViews(before, hit).map(beat => beat.type)).toEqual(['shotResolved'])
	const planted = view({ round: 2, history: hit.board.history, attempts: [attempt(0, { id: 3 }), attempt(1, { id: 4, target: { x: 4, y: 1 } })] })
	expect(diffViews(hit, planted)).toEqual([
		{ type: 'flagReplaced', lane: 1, point: { x: 4, y: 1 } },
		{ type: 'roundAdvanced', round: 2, tiebreak: false },
	])
})

test('first flag after setup and a skipped revision', () => {
	const setup = view({ phase: 'setup', round: 0, attempts: [], history: [] })
	const play = view({ attempts: [attempt(0), attempt(1, { target: { x: 2, y: 2 } })] })
	expect(diffViews(setup, play)).toEqual([{ type: 'flagReplaced', lane: 1, point: { x: 2, y: 2 } }])
	expect(diffViews(setup, { ...setup, board: { ...setup.board, drawId: 2 } })).toEqual([{ type: 'axesDrawn', drawId: 2 }])
	// Two shots landed between the views we saw: both still play, in id order.
	const skipped = view({ history: [shot(2, 1, false), shot(1, 0, false)], round: 4, outcome: 'red', phase: 'finished' }, { status: 'finished' })
	expect(diffViews(view(), skipped).map(beat => beat.type === 'shotResolved' ? beat.shot.id : beat.type)).toEqual([1, 2, 'roundAdvanced', 'finished'])
	expect(diffViews(view(), skipped)).toContainEqual({ type: 'roundAdvanced', round: 4, tiebreak: true })
})

test('clue arrives once per attempt', () => {
	const waiting = view({ attempts: [attempt(0, { phase: 'locked' }), attempt(1)] })
	const aiming = view({ attempts: [attempt(0, { phase: 'aiming', clue: 'Ice' }), attempt(1)] })
	expect(diffViews(waiting, aiming)).toEqual([{ type: 'clueArrived', lane: 0, attempt: 1, clue: 'Ice' }])
	expect(diffViews(aiming, aiming)).toEqual([])
})

test('a paused game', () => {
	const pause = { id: 1, showAt: 0, missing: [{ seat: 2, reason: 'offline' as const, deadline: 0 }], votes: [] }
	const paused = view({}, { pause })
	expect(diffViews(view(), paused)).toEqual([{ type: 'paused', missing: [2] }])
	expect(diffViews(paused, view({}, { pause: { ...pause, votes: [0] } }))).toEqual([{ type: 'voteChanged', votes: [0] }])
	expect(diffViews(paused, view())).toEqual([{ type: 'resumed' }])
})

test('abandoned replaces every other beat', () => {
	const abandoned: MatchView = { id: 'g1', roomId: 'r1', revision: 2, serverTime: 0, players: [], seat: 1, status: 'abandoned', reason: 'player_quit', responsible: 2 }
	expect(diffViews(view(), abandoned)).toEqual([{ type: 'abandoned' }])
	expect(diffViews(abandoned, abandoned)).toEqual([])
})
