import type { MatchView } from '#shared/rooms'
// Relative so `bun test` can load it without Nuxt's aliases.
import { roles, type Lane, type Point, type Shot } from '../../shared/game'

/** Small presentation events derived from two consecutive server snapshots. */
export type Beat =
	| { type: 'axesDrawn', drawId: number }
	| { type: 'clueArrived', lane: Lane, attempt: number, clue: string | null }
	| { type: 'shotResolved', lane: Lane, shot: Shot }
	| { type: 'flagReplaced', lane: Lane, point: Point }
	| { type: 'roundAdvanced', round: number, tiebreak: boolean }
	| { type: 'paused', missing: number[] }
	| { type: 'resumed' }
	| { type: 'voteChanged', votes: number[] }
	| { type: 'abandoned' }
	| { type: 'finished' }

/** Ordered beats that lead from `prev` to `next`; empty when nothing visible changed. */
export function diffViews(prev: MatchView, next: MatchView): Beat[] {
	if (prev.id !== next.id || prev.status === 'abandoned') return []
	if (next.status === 'abandoned') return [{ type: 'abandoned' }]
	const before = prev.board
	const after = next.board
	const beats: Beat[] = []

	if (prev.pause && (!next.pause || next.pause.id !== prev.pause.id)) beats.push({ type: 'resumed' })

	if (after.phase === 'setup' && after.drawId !== before.drawId) beats.push({ type: 'axesDrawn', drawId: after.drawId })

	// Co-op reveals both shots of a round together: the viewer's own shot plays first.
	const mine = roles[after.mode][next.seat]?.guess
	const known = new Set(before.history.map(shot => shot.id))
	const shots = after.history
		.filter(shot => !known.has(shot.id))
		.sort((a, b) => a.round - b.round || Number(b.lane === mine) - Number(a.lane === mine) || a.id - b.id)
	for (const shot of shots) beats.push({ type: 'shotResolved', lane: shot.lane, shot })

	for (const attempt of after.attempts) {
		const old = before.attempts.find(item => item.lane === attempt.lane)
		const { target } = attempt
		if (target && (old?.target?.x !== target.x || old.target.y !== target.y)) beats.push({ type: 'flagReplaced', lane: attempt.lane, point: target })
	}

	if (after.round > before.round && after.round > 1) beats.push({ type: 'roundAdvanced', round: after.round, tiebreak: after.round > next.config.rounds })

	for (const attempt of after.attempts) {
		const old = before.attempts.find(item => item.id === attempt.id && item.lane === attempt.lane)
		if ((attempt.phase === 'aiming' && old?.phase !== 'aiming') || (attempt.clue && !old?.clue)) {
			beats.push({ type: 'clueArrived', lane: attempt.lane, attempt: attempt.id, clue: attempt.clue })
		}
	}

	if (next.pause && next.pause.id !== prev.pause?.id) beats.push({ type: 'paused', missing: next.pause.missing.map(item => item.seat) })
	else if (next.pause && prev.pause && next.pause.votes.join() !== prev.pause.votes.join()) beats.push({ type: 'voteChanged', votes: next.pause.votes })

	if (next.status === 'finished' && prev.status !== 'finished') beats.push({ type: 'finished' })
	return beats
}
