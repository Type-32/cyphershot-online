import { expect, test } from 'bun:test'
import { matchCommand } from '../shared/rooms'
import { GameError } from '../shared/errors'
import { coordinateLabel, deck, seatCount, type Mode, type Point } from '../shared/game'
import { actions, applyMove, createRules, project } from '../server/utils/game/rules'

const actionId = '597d8aa7-93c3-47b1-9651-d72433fa8b14'
const a6 = { x: 5, y: 0 }
const e2 = { x: 1, y: 4 }
const miss = { x: 3, y: 3 }

function table(mode: Mode, setup = false, draws = [1, 0, 5, 0, 1, 4]) {
	function random(max: number) {
		const value = draws.shift()
		if (value === undefined || value >= max) throw new Error('Unexpected random draw')
		return value
	}
	const state = createRules(mode, random)
	function accept(seat: number, drawId = state.drawId) {
		applyMove(state, seat, { type: 'accept', drawId, actionId }, random)
	}
	function clue(seat: number, clue = 'Ice cube', round = state.round) {
		applyMove(state, seat, { type: 'clue', clue, round, actionId }, random)
	}
	function guess(seat: number, point: Point, round = state.round) {
		applyMove(state, seat, { type: 'guess', point, round, actionId }, random)
	}
	function flag(seat: number, point: Point) {
		applyMove(state, seat, { type: 'flag', point, round: state.round, actionId }, random)
	}
	if (!setup) for (let seat = 0; seat < seatCount(mode); seat++) accept(seat)
	return { state, random, accept, clue, guess, flag }
}

test('all ordered draws are distinct and preserve each card’s orientation', () => {
	expect(deck.map(card => card.join('/'))).toEqual([
		'Cold/Hot', 'Sticky/Slippery', 'Soft/Hard', 'Sweet/Bitter', 'Dry/Wet', 'Dark/Bright',
		'Light/Heavy', 'Matte/Shiny', 'Rough/Smooth', 'Quiet/Loud', 'Calm/Chaotic', 'Boring/Exciting',
		'Playful/Serious', 'Simple/Complex', 'Cheap/Expensive', 'Common/Rare', 'Natural/Artificial', 'Safe/Dangerous'
	])
	const draws = new Set<string>()
	for (let i = 0; i < 18; i++) {
		for (let j = 0; j < 17; j++) {
			const { axes } = createRules('classic', max => max === 18 ? i : j)
			expect(axes.x).not.toEqual(axes.y)
			draws.add(`${axes.x}/${axes.y}`)
		}
	}
	expect(draws.size).toBe(18 * 17)
})

test('coordinates and command validation survive nesting in a larger API union', () => {
	expect(coordinateLabel(a6)).toBe('A6')
	expect(coordinateLabel({ x: 0, y: 5 })).toBe('F1')
	const schema = matchCommand
	const shot = { type: 'guess', point: a6, round: 1, actionId }
	expect(schema.parse(shot)).toEqual(shot)
	for (const point of [{ x: -1, y: 1 }, { x: 5, y: 8 }, { x: 0.5, y: 1 }, { x: '3', y: 1 }]) {
		const result = schema.safeParse({ ...shot, point })
		expect(result.error?.issues[0]?.path[0]).toBe('point')
	}
	const clue = schema.safeParse({ type: 'clue', round: 1, actionId, clue: 'x'.repeat(257) })
	expect(clue.error?.issues[0]?.path).toEqual(['clue'])
	for (const patch of [{ round: 1.5 }, { actionId: 'bad' }, { hit: true }, { point: { ...a6, target: true } }]) {
		expect(schema.safeParse({ ...shot, ...patch }).success).toBe(false)
	}
})

test('redrawing resets votes, rejects old commands and locks axes on unanimous acceptance', () => {
	const { state, random, accept } = table('classic', true, [0, 0, 1, 0, 5, 0, 1, 4])
	const redraw = () => applyMove(state, 0, { type: 'redraw', drawId: 1, actionId }, random)
	accept(0)
	expect(actions(state, 0)).toEqual(['redraw'])
	expect(() => accept(0)).toThrow(new GameError('ALREADY_SUBMITTED'))
	redraw()
	expect(project(state, 0)).toMatchObject({ drawId: 2, accepted: [], attempts: [], phase: 'setup' })
	expect(() => accept(2, 1)).toThrow(new GameError('STALE_ACTION'))
	expect(redraw).toThrow(new GameError('STALE_ACTION'))
	for (const seat of [0, 1, 2]) accept(seat)
	expect(state.phase).toBe('setup')
	accept(3)
	expect(state.axes).toEqual({ x: ['Sticky', 'Slippery'], y: ['Cold', 'Hot'] })
	expect(state.phase).toBe('play')
	expect(() => accept(1)).toThrow(new GameError('INVALID_PHASE'))
	expect(() => project(state, 4)).toThrow(new GameError('INVALID_ROLE'))
})

test('only the Informant can lock a normalized clue without axis words or coordinates', () => {
	const { state, clue, guess } = table('classic')
	expect(() => clue(1)).toThrow(new GameError('INVALID_ROLE'))
	expect(() => guess(0, a6)).toThrow(new GameError('INVALID_ROLE'))
	expect(() => guess(1, a6)).toThrow(new GameError('INVALID_PHASE'))
	for (const text of [' ', '...', 'lake under deep snow', 'Sticky!', 'slippery-slope', 'cOlD', 'h.o.t',
		'ＣＯＬＤ', 'lake (B)', 'A6', 'F-2', 'snow３', '7', 'Ⅳ', 's\u200bky', 'x'.repeat(81)]) {
		expect(() => clue(0, text)).toThrow(new GameError('INVALID_CLUE'))
	}
	clue(0, '  Ｉce\t  cube  ')
	expect(project(state, 1).attempts[0]?.clue).toBe('Ice cube')
	expect(() => clue(0, 'Glacier')).toThrow(new GameError('ALREADY_SUBMITTED'))
	expect(actions(state, 0)).toEqual([])
	expect(actions(state, 1)).toEqual(['guess'])
})

test('Classic exposes only the correct flag, marks and clues to each seat, including after restore', () => {
	const { state, clue, guess } = table('classic')
	for (const seat of [0, 1, 2, 3]) {
		const view = project(state, seat)
		const seesBlue = seat === 0 || seat === 3
		expect(view.attempts.map(item => item.target)).toEqual(seesBlue ? [a6, null] : [null, e2])
		expect(JSON.stringify(view)).not.toContain(JSON.stringify(seesBlue ? e2 : a6))
	}
	clue(0)
	expect(project(state, 2).attempts[0]).toMatchObject({ phase: 'aiming', clue: null })
	const id = project(state, 1).attempts[0]!.id
	guess(1, miss)
	for (const seat of [0, 1, 2, 3]) {
		const view = project(JSON.parse(JSON.stringify(state)), seat)
		expect(view).toEqual(project(state, seat))
		expect(view.attempts[0]).toMatchObject({ id, phase: 'resolved' })
		if (seat >= 2) expect(JSON.stringify(view)).not.toContain('Ice cube')
		expect(JSON.stringify(view)).not.toContain(JSON.stringify(seat === 0 || seat === 3 ? e2 : a6))
		if (seat === 2) {
			expect(view.history).toEqual([])
			expect(view.attempts[0]?.marks).toEqual([])
		} else {
			expect(view.history).toEqual([{ id, round: 1, lane: 0, clue: seat === 3 ? null : 'Ice cube', guess: miss, hit: false }])
			expect(view.attempts[0]?.marks).toEqual([{ guess: miss, hit: false }])
		}
	}
})

test('Ice cube → A6 scores once, preserves the other shot and replaces only the hit flag', () => {
	const { state, clue, guess, flag } = table('classic')
	clue(0)
	guess(1, a6)
	expect(() => guess(1, a6)).toThrow(new GameError('ALREADY_SUBMITTED'))
	expect(() => flag(3, miss)).toThrow(new GameError('FLAG_PLACEMENT_DENIED'))
	expect(project(state, 1).score).toEqual({ red: 1, blue: 0 })
	clue(2, 'Cloud')
	guess(3, miss)
	expect(state.phase).toBe('replacement')
	expect(actions(state, 3)).toEqual(['flag'])
	expect(actions(state, 1)).toEqual([])
	expect(() => flag(1, miss)).toThrow(new GameError('FLAG_PLACEMENT_DENIED'))
	expect(() => flag(2, miss)).toThrow(new GameError('INVALID_ROLE'))
	const next = { x: 1, y: 2 }
	flag(3, next)
	expect(project(state, 0).attempts[0]).toMatchObject({ target: next, marks: [] })
	expect(project(state, 1).attempts[1]).toMatchObject({ target: e2, marks: [{ guess: miss, hit: false }] })
	expect(JSON.stringify(project(state, 1))).not.toContain(JSON.stringify(next))
	expect(project(state, 0).history[0]).toMatchObject({ clue: 'Ice cube', hit: true, guess: a6 })
	expect(() => clue(0, 'Lake', 1)).toThrow(new GameError('STALE_ACTION'))
	expect(() => guess(3, e2, 1)).toThrow(new GameError('STALE_ACTION'))
})

test('both Agents can hit; the next round waits for both replacements', () => {
	const { state, clue, guess, flag } = table('classic')
	clue(2)
	clue(0)
	guess(3, e2)
	expect(actions(state, 1)).toEqual(['guess'])
	guess(1, a6)
	expect(project(state, 0).replacing).toEqual([0, 1])
	flag(1, miss)
	expect(project(state, 0).replacing).toEqual([0])
	expect(actions(state, 0)).toEqual([])
	expect(actions(state, 1)).toEqual([])
	expect(actions(state, 3)).toEqual(['flag'])
	expect(() => flag(1, a6)).toThrow(new GameError('FLAG_PLACEMENT_DENIED'))
	flag(3, a6)
	expect(project(state, 1)).toMatchObject({ round: 2, score: { red: 1, blue: 1 }, phase: 'play' })
	expect(project(state, 1).history.map(shot => shot.id)).toEqual([2, 1])
	expect(project(state, 1).attempts.map(item => item.id)).toEqual([3, 4])
})

for (const outcome of ['red', 'blue', 'draw'] as const) {
	test(`Classic settles ${outcome} only after both final guesses, without replacing flags`, () => {
		const { state, clue, guess } = table('classic')
		const last = outcome === 'red' ? 3 : 4
		for (let round = 1; round <= last; round++) {
			expect(state.round).toBe(round)
			clue(2)
			guess(3, round === last && outcome === 'blue' ? e2 : miss)
			expect(state.outcome).toBeNull()
			clue(0)
			guess(1, round === last && outcome === 'red' ? a6 : miss)
		}
		expect(state.outcome).toBe(outcome)
		expect(state.phase).toBe('finished')
		expect(actions(state, 3)).toEqual([])
		expect(() => clue(0)).toThrow(new GameError('GAME_FINISHED'))
	})
}

test('Co-op barriers hide the first clue, then the first shot and its result through reconnect', () => {
	// After the hit on E2 (cell 25) the new flag is drawn from the other 35 cells: draw 31 is cell 32, F3.
	const { state, clue, guess, flag } = table('coop', false, [1, 0, 5, 0, 1, 4, 31])
	clue(1, 'Cloud')
	expect(actions(state, 1)).toEqual([])
	expect(JSON.stringify(project(state, 0))).not.toContain('Cloud')
	expect(() => guess(0, e2)).toThrow(new GameError('INVALID_PHASE'))
	expect(() => flag(1, miss)).toThrow(new GameError('INVALID_ROLE'))
	clue(0)
	const before = project(state, 1)
	expect(before.attempts.map(item => item.clue)).toEqual(['Ice cube', 'Cloud'])
	expect(JSON.stringify(before)).not.toContain(JSON.stringify(a6))
	expect(JSON.stringify(project(state, 0))).not.toContain(JSON.stringify(e2))
	guess(0, e2)
	expect(() => guess(0, miss)).toThrow(new GameError('ALREADY_SUBMITTED'))
	expect(project(JSON.parse(JSON.stringify(state)), 1)).toEqual(before)
	expect(project(state, 0)).toMatchObject({ score: { coop: 0 }, history: [], actions: [] })
	guess(1, miss)
	const after = project(state, 1)
	expect(before.attempts.map(item => item.marks)).toEqual([[], []])
	expect(after.score).toEqual({ coop: 1 })
	expect(after.history.map(item => item.id)).toEqual(before.attempts.map(item => item.id))
	expect(after.attempts[1]).toMatchObject({ target: { x: 2, y: 5 }, marks: [] })
	expect(after.attempts[0]).toMatchObject({ target: null, marks: [{ guess: miss, hit: false }] })
	expect(project(state, 0).attempts[0]?.target).toEqual(a6)
	expect(JSON.stringify(after)).not.toContain(JSON.stringify(a6))
	expect(JSON.stringify(project(state, 0))).not.toContain(JSON.stringify({ x: 2, y: 5 }))
})

test('Co-op ends at each possible shared score after three rounds with no terminal redraw', () => {
	for (let points = 0; points <= 6; points++) {
		const draws = [1, 0, 5, 0, 1, 4]
		for (let i = 0; i < Math.min(points, 4); i++) draws.push(0)
		const { state, clue, guess } = table('coop', false, draws)
		for (let round = 0; round < 3; round++) {
			clue(0)
			clue(1)
			for (const giver of [0, 1]) {
				const answer = project(state, giver).attempts[giver]!.target!
				guess(1 - giver, round * 2 + giver < points ? answer : miss)
			}
		}
		expect(project(state, 0)).toMatchObject({ outcome: 'coop', phase: 'finished', score: { coop: points }, round: 3, actions: [] })
		expect(state.history).toHaveLength(6)
		// A found flag always moves.
		for (const [i, shot] of state.history.entries()) {
			const next = state.history.slice(i + 1).find(later => later.lane === shot.lane)
			if (shot.hit && next?.hit) expect(next.guess).not.toEqual(shot.guess)
		}
	}
})
