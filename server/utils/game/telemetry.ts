import { roles, type Lane, type Point } from '../../../shared/game'
import type { Match } from './match'

export type EventType =
	| 'started' | 'redrawn' | 'accepted' | 'round' | 'clue' | 'fired' | 'shot' | 'flag'
	| 'missing' | 'returned' | 'paused' | 'resumed' | 'vote' | 'abandoned' | 'finished'
export type GameEvent = { type: EventType, seat: number | null, data: Record<string, unknown> }

const lanes = [0, 1] as const
const wordCount = (clue: string) => clue.match(/\p{L}[\p{L}\p{M}]*/gu)?.length ?? 0
/** Grid steps between two points, counting diagonals as one: 0 is a hit, 1 a neighbour. */
const off = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))

/** Match time in ms at `now`, pauses excluded. Null for matches started before it was tracked. */
export function activeMs(m: Match, now: number) {
	if (m.startedAt == null) return null
	return now - m.startedAt - (m.pausedTotal ?? 0) - (m.pausedAt === null ? 0 : now - m.pausedAt)
}

/**
 * What happened between two states of one match, in order: interruptions settling first, then the move,
 * then what it caused. `actor` made the move (null for the clock). A shot shows twice: `fired` when the
 * guess is placed (its time), `shot` when it resolves (Co-op waits for both).
 */
export function changes(before: Match, after: Match, actor: number | null, now: number): GameEvent[] {
	const events: GameEvent[] = []
	const add = (type: EventType, seat: number | null, data: Record<string, unknown> = {}) => events.push({ type, seat, data })
	const b = before.rules
	const a = after.rules
	const seats = roles[a.mode]
	const guesser = (lane: Lane) => seats.findIndex(role => role.guess === lane)
	const absent = (m: Match, seat: number) => m.missing.some(p => p.seat === seat)

	for (const p of before.missing) if (!absent(after, p.seat) && !after.end) add('returned', p.seat, { reason: p.reason })
	if (before.pausedAt !== null && after.pausedAt === null) add('resumed', null, { ms: now - before.pausedAt })

	if (a.drawId !== b.drawId) add('redrawn', actor, { axes: a.axes })
	for (const seat of a.accepted) if (!b.accepted.includes(seat)) add('accepted', seat)

	const sameRound = a.round === b.round
	for (const lane of lanes) {
		const clue = a.lanes[lane].clue
		if (sameRound && clue && !b.lanes[lane].clue) add('clue', seats.findIndex(role => role.clue === lane), { lane, round: a.round, clue, words: wordCount(clue) })
	}

	const fired = new Set<Lane>()
	for (const lane of lanes) {
		const guess = sameRound ? a.lanes[lane].guess : null
		if (guess && !b.lanes[lane].guess) {
			fired.add(lane)
			add('fired', guesser(lane), { lane, round: a.round, guess })
		}
	}
	const known = new Set(b.history.map(shot => shot.id))
	const resolved = a.history.filter(shot => !known.has(shot.id))
	// A shot placed and resolved in this same change (Classic, or Co-op's second shooter) was fired just now.
	for (const { lane, round, guess } of resolved) if (!b.lanes[lane].guess && !fired.has(lane)) add('fired', guesser(lane), { lane, round, guess })
	for (const shot of resolved) {
		const { lane, round, clue, guess, hit } = shot
		const target = b.lanes[lane].target
		add('shot', guesser(lane), { lane, round, clue, guess, target, hit, off: target ? off(guess, target) : null })
	}

	for (const lane of lanes) {
		const point = a.lanes[lane].target
		if (b.phase === 'replacement' && point && !b.lanes[lane].target) {
			add('flag', seats.findIndex(role => role.visible === lane && role.guess !== null), { lane, point })
		}
	}
	if (a.phase === 'play' && !sameRound) add('round', null, { round: a.round, targets: a.lanes.map(attempt => attempt.target) })

	for (const p of after.missing) if (!absent(before, p.seat)) add('missing', p.seat, { reason: p.reason })
	if (before.pausedAt === null && after.pausedAt !== null) add('paused', null, { seats: after.missing.map(p => p.seat) })
	if (after.pauseId === before.pauseId) {
		for (const seat of after.votes) if (!before.votes.includes(seat)) add('vote', seat, { vote: true })
		for (const seat of before.votes) if (!after.votes.includes(seat)) add('vote', seat, { vote: false })
	}

	if (after.end && !before.end) add('abandoned', after.end.responsible, { reason: after.end.reason })
	if (a.outcome && !b.outcome) add('finished', null, { outcome: a.outcome, scores: a.scores, rounds: a.round })
	return events
}
