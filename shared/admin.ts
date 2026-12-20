import { z } from 'zod'
import type { Profile } from './profile'

export const ranges = ['7', '30', '90', 'all'] as const
export type Range = typeof ranges[number]

export type Overview = {
	days: { day: string, active: number, new: number, finished: number, abandoned: number }[]
	peak: { day: string, active: number } | null
	players: number
	/** Median match time of finished matches, pauses excluded. */
	medianMs: number | null
	hitRate: number | null
	letters: number
	ratings: Record<string, number | null>
}

export type Tally<K> = { key: K, shots: number, hitRate: number, avgOff: number }
export type WordStats = { shots: number, pairs: Tally<string>[], lengths: Tally<number>[], words: Tally<string>[] }

export type FeedbackStats = {
	ratings: { name: string, counts: number[], total: number, average: number | null }[]
	problems: { key: string, count: number }[]
	similar: { key: string, count: number }[]
	answered: number
	comments: { gameId: string, username: string, mode: string, status: string, fun: number | null, comment: string, createdAt: string }[]
}

export const matchQuery = z.object({
	page: z.coerce.number().int().min(1).default(1),
	mode: z.enum(['classic', 'coop']).optional(),
	status: z.enum(['playing', 'finished', 'abandoned']).optional(),
	from: z.iso.date().optional(),
	to: z.iso.date().optional(),
	/** Settings version; 0 for matches played on the shipped values. */
	version: z.coerce.number().int().min(0).optional(),
})
export const matchPage = 25

export type MatchRow = {
	id: string, mode: 'classic' | 'coop', status: 'playing' | 'finished' | 'abandoned', outcome: string | null, endReason: string | null,
	startedAt: string, endedAt: string | null, rounds: number, scores: [number, number], players: string[], durationMs: number | null, letters: number,
	settingsVersion: number | null,
}
export type MatchDetail = {
	/** `grid`: the board's points per side. */
	match: MatchRow & { grid: number }
	players: { seat: number, username: string, userId: string }[]
	events: { revision: number, index: number, at: string, active: number | null, seat: number | null, type: string, data: Record<string, unknown> }[]
	feedback: { username: string, fun: number | null, difficulty: number | null, clues: number | null, guessing: number | null, pace: number | null, effects: number | null, problems: string[] | null, comment: string | null, createdAt: string }[]
}

export const deleteBody = z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) })
export const grantBody = z.strictObject({ userId: z.string().trim().min(1).max(255) })
export type StaffMember = Profile & { createdAt: string }
