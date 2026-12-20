import { expect, test } from 'bun:test'
import { startMatch, submit, synchronize, type Match } from '../server/utils/game/match'
import { activeMs, changes } from '../server/utils/game/telemetry'

const random = () => 0
const actionId = crypto.randomUUID()

/** Runs one change on the match and returns the events it records. */
function step(m: Match, actor: number | null, now: number, act: () => void) {
	const before = structuredClone(m)
	act()
	return changes(before, m, actor, now).map(e => [e.type, e.seat, e.data] as const)
}

test('a Co-op match records each move once, in order, with flags, misses and pause-free time', () => {
	const m = startMatch('coop', 0, random)
	const move = (seat: number, cmd: Parameters<typeof submit>[2], now: number) => step(m, seat, now, () => submit(m, seat, cmd, now, random))
	expect(move(0, { type: 'redraw', drawId: 1, actionId }, 1)).toEqual([['redrawn', 0, { axes: m.rules.axes }]])
	expect(move(0, { type: 'accept', drawId: 2, actionId }, 2)).toEqual([['accepted', 0, {}]])
	expect(move(1, { type: 'accept', drawId: 2, actionId }, 3)).toEqual([
		['accepted', 1, {}],
		['round', null, { round: 1, targets: [{ x: 0, y: 0 }, { x: 0, y: 0 }] }],
	])
	expect(move(0, { type: 'clue', clue: 'Pale ice', round: 1, actionId }, 4)).toEqual([['clue', 0, { lane: 0, round: 1, clue: 'Pale ice', words: 2 }]])
	move(1, { type: 'clue', clue: 'Ash', round: 1, actionId }, 5)
	// Co-op keeps the first shot hidden: it is timed when fired and resolved with the partner's.
	expect(move(1, { type: 'guess', point: { x: 0, y: 0 }, round: 1, actionId }, 6)).toEqual([['fired', 1, { lane: 0, round: 1, guess: { x: 0, y: 0 } }]])
	expect(move(0, { type: 'guess', point: { x: 2, y: 3 }, round: 1, actionId }, 7)).toEqual([
		['fired', 0, { lane: 1, round: 1, guess: { x: 2, y: 3 } }],
		['shot', 1, { lane: 0, round: 1, clue: 'Pale ice', guess: { x: 0, y: 0 }, target: { x: 0, y: 0 }, hit: true, off: 0 }],
		['shot', 0, { lane: 1, round: 1, clue: 'Ash', guess: { x: 2, y: 3 }, target: { x: 0, y: 0 }, hit: false, off: 3 }],
		['round', null, { round: 2, targets: [{ x: 1, y: 0 }, { x: 0, y: 0 }] }],
	])

	expect(step(m, null, 100, () => synchronize(m, 100, [true, false], []))).toEqual([['missing', 1, { reason: 'offline' }], ['paused', null, { seats: [1] }]])
	expect(step(m, null, 160, () => synchronize(m, 160, [true, true], []))).toEqual([['returned', 1, { reason: 'offline' }], ['resumed', null, { ms: 60 }]])
	expect(activeMs(m, 200)).toBe(140)

	step(m, null, 205, () => synchronize(m, 205, [true, false], []))
	// The only player left can end a Co-op match alone.
	expect(move(0, { type: 'abandon-vote', vote: true, pauseId: m.pauseId, actionId }, 210)).toEqual([['vote', 0, { vote: true }], ['abandoned', null, { reason: 'unanimous_vote' }]])
	// A refused command changes nothing, so it records nothing.
	expect(step(m, 0, 220, () => expect(() => submit(m, 0, { type: 'clue', clue: 'Late', round: 2, actionId }, 220, random)).toThrow())).toEqual([])
})
