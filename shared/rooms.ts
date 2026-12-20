import { z } from 'zod'
import { gameCommand, type Mode, type PlayerGameView } from './game'
import type { ClientConfig } from './settings'

const actionId = z.uuid()
export const roomCommand = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('create'), actionId, mode: z.enum(['classic', 'coop']) }),
	z.strictObject({ type: z.literal('join'), actionId, code: z.string().trim().toUpperCase().regex(/^[0-9A-HJKMNP-TV-Z]{6}$/) }),
	z.strictObject({ type: z.literal('seat'), actionId, seat: z.union([z.int().min(0).max(3), z.literal('random')]) }),
	z.strictObject({ type: z.literal('ready'), actionId, ready: z.boolean() }),
	z.strictObject({ type: z.enum(['start', 'rematch', 'leave']), actionId }),
])
export type RoomCommand = z.infer<typeof roomCommand>

export const matchCommand = z.discriminatedUnion('type', [gameCommand,
	z.strictObject({ type: z.literal('quit'), actionId, confirm: z.literal(true) }),
	z.strictObject({ type: z.literal('abandon-vote'), actionId, vote: z.boolean(), pauseId: z.int().positive() }),
	z.strictObject({ type: z.literal('return'), actionId, pauseId: z.int().positive() }),
])
export type MatchCommand = z.infer<typeof matchCommand>
export type EndReason = 'player_quit' | 'reconnect_timeout' | 'inactivity_timeout' | 'unanimous_vote' | 'player_banned'
export type Absence = { seat: number, reason: 'inactive' | 'offline', deadline: number }
export type Player = { userId: string, username: string, seat: number }
export type RoomView = {
	id: string, code: string, hostId: string | null, mode: Mode, revision: number, serverTime: number,
	status: 'playing' | 'lobby', gameId: string | null, members: (Player & { ready: boolean, online: boolean })[],
	/** My view of `gameId` (running or latest), or null when I was not in it. */
	match: MatchView | null,
}
export type BoardView = Omit<PlayerGameView, 'actions'> & { actions: MatchCommand['type'][] }
export type MatchView = {
	id: string, roomId: string, revision: number, serverTime: number, players: Player[], seat: number, config: ClientConfig,
} & ({ status: 'abandoned', reason: EndReason, responsible: number | null } | {
	status: 'playing' | 'finished', warnAt: number | null, inactiveAt: number | null,
	board: BoardView,
	pause: { id: number, showAt: number, missing: Absence[], votes: number[] } | null,
})
