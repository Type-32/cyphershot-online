import { createHash, randomInt } from 'node:crypto'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { activeSession, game, gameEvent, gamePlayer, receipt, room, roomMember, user } from '../../db/schema'
import { GameError } from '../../../shared/errors'
import { seatCount } from '../../../shared/game'
import type { MatchCommand, Player, RoomCommand, RoomView } from '../../../shared/rooms'
import type { Db, Tx } from '../api'
import { defaultSettings, matchConfig, type Current } from '../../../shared/settings'
import { matchView, startMatch, submit, synchronize, type Match } from './match'
import { activeMs, changes, type GameEvent } from './telemetry'

export type Notice = { users: string[], type: 'room.updated' | 'game.updated' | 'presence', id: string, revision: number }
export type PlayRequest = { resource: 'rooms', id?: string, command?: RoomCommand } | { resource: 'games', id: string, command?: MatchCommand }
type Room = typeof room.$inferSelect
type Game = typeof game.$inferSelect
type Member = RoomView['members'][number] & { banned: boolean }
type Target = { roomId: string } | { gameId: string } | { memberId: string }
// Drizzle queries run when awaited; queued writes are sent together, in order, in one round trip.
type Write = PromiseLike<unknown>
type Loaded = { r: Room, g: Game | undefined, members: Member[], players: (Player & { gameId: string })[], prior: typeof receipt.$inferSelect | undefined }
/** Each locked match as last saved, so a save records only what changed since. */
const recorded = new WeakMap<Game, Match>()

function record(tx: Tx, g: Game, events: GameEvent[], now: number, writes: Write[]) {
	if (!events.length) return
	const active = activeMs(g.state, now)
	writes.push(tx.insert(gameEvent).values(events.map((e, index) => ({
		gameId: g.id, revision: g.revision, index, at: new Date(now), active, seat: e.seat, type: e.type, data: e.data,
	}))))
}

// The store takes the settings in force as input, so it never reads the database for them.
const shipped: Current = { version: null, values: defaultSettings }
const offlineMs = (current: Current) => current.values.presence.offline * 1000

/** A player is present while their session is live and was heard from within the offline limit. */
export function isOnline(seen: Date | null, expires: Date | null, now: number, offline = offlineMs(shipped)) {
	return !!seen && !!expires && seen.getTime() > now - offline && expires.getTime() > now
}

/**
 * Every query a room or match needs, sent together. Locking takes the room row first; the rest run after it.
 * `self` is the player making the request: present by definition, while their heartbeat is written alongside.
 */
async function load(q: Tx | Db, target: Target, lock: boolean, current: Current, self?: string, actionId?: string): Promise<Loaded | undefined> {
	const ids = 'roomId' in target ? [target.roomId]
		: 'gameId' in target ? q.select({ id: game.roomId }).from(game).where(eq(game.id, target.gameId))
		: q.select({ id: roomMember.roomId }).from(roomMember).where(eq(roomMember.userId, target.memberId))
	const roomQuery = q.select({ r: room, g: game }).from(room).leftJoin(game, eq(game.id, room.gameId)).where(inArray(room.id, ids))
	const gameIds = 'gameId' in target ? [target.gameId] : q.select({ id: room.gameId }).from(room).where(inArray(room.id, ids))
	const [rows, roster, players, requested, prior] = await Promise.all([
		lock ? roomQuery.for('update', { of: room }) : roomQuery,
		q.select({
			userId: user.id, username: user.username, seat: roomMember.seat, ready: roomMember.ready,
			banned: user.banned, banExpires: user.banExpires, seen: activeSession.seenAt, expires: activeSession.expiresAt,
		}).from(roomMember).innerJoin(user, eq(roomMember.userId, user.id)).leftJoin(activeSession, eq(activeSession.userId, user.id))
			.where(inArray(roomMember.roomId, ids)).orderBy(asc(roomMember.joinedAt), asc(roomMember.userId)),
		q.select({ userId: user.id, username: user.username, seat: gamePlayer.seat, gameId: gamePlayer.gameId })
			.from(gamePlayer).innerJoin(user, eq(user.id, gamePlayer.userId)).where(inArray(gamePlayer.gameId, gameIds)).orderBy(gamePlayer.seat),
		'gameId' in target ? q.select().from(game).where(eq(game.id, target.gameId)) : [],
		self && actionId ? q.select().from(receipt).where(and(eq(receipt.userId, self), eq(receipt.actionId, actionId))) : [],
	])
	const row = rows[0]
	if (!row) return
	if (lock) for (const g of [row.g, requested[0]]) if (g) recorded.set(g, structuredClone(g.state))
	const now = Date.now()
	const members = roster.map(({ banned, banExpires, seen, expires, ...member }) => ({
		...member, banned: banned && (!banExpires || banExpires.getTime() > now), online: member.userId === self || isOnline(seen, expires, now, offlineMs(current)),
	}))
	return { r: row.r, g: requested[0] ?? row.g ?? undefined, members, players, prior: prior[0] }
}

function expired(r: Room, now: number) {
	return r.status === 'expired' || (r.expiresAt !== null && r.expiresAt.getTime() <= now)
}

function seatsOnline(members: Member[]) {
	const online = members.map(() => false)
	for (const p of members) online[p.seat] = p.online
	return online
}

function view(l: Loaded, g: Game | undefined, userId: string, now: number) {
	const seat = g && l.players.find(p => p.gameId === g.id && p.userId === userId)?.seat
	if (!g || seat === undefined) return null
	const players = l.players.filter(p => p.gameId === g.id).map(({ gameId: _, ...p }) => p)
	return matchView(g.state, g.id, g.roomId, g.revision, players, seat, now)
}

function roomView(l: Loaded, userId: string, now: number): RoomView {
	const { r, members } = l
	if (!members.some(p => p.userId === userId)) throw new GameError('NOT_ROOM_MEMBER')
	return {
		id: r.id, code: r.code, mode: r.mode, hostId: r.hostId, revision: r.revision, serverTime: now,
		status: r.status === 'playing' ? 'playing' : 'lobby', gameId: r.gameId,
		members: members.map(({ userId, username, seat, ready, online }) => ({ userId, username, seat, ready, online })),
		match: view(l, l.g?.id === r.gameId ? l.g : undefined, userId, now),
	}
}

/**
 * Lock-free read. Returns `undefined` when the read would change something (a deadline is due,
 * presence changes the match, a banned member must leave); the caller then takes the locked path.
 */
export async function peek(q: Db, userId: string, req: PlayRequest, inForce = shipped) {
	const target: Target = req.resource === 'games' ? { gameId: req.id } : req.id ? { roomId: req.id } : { memberId: userId }
	const l = await load(q, target, false, inForce, userId)
	const now = Date.now()
	if (!l) {
		if (req.resource === 'games') throw new GameError('GAME_NOT_FOUND')
		if (req.id) throw new GameError('ROOM_NOT_FOUND')
		return null
	}
	if (expired(l.r, now)) throw new GameError('ROOM_NOT_FOUND')
	const current = l.r.status === 'playing' && l.r.gameId === l.g?.id ? l.g : undefined
	const banned = l.members.filter(p => p.banned).map(p => p.seat)
	if (current ? synchronize(structuredClone(current.state), now, seatsOnline(l.members), banned) : banned.length) return
	if (req.resource === 'rooms') return roomView(l, userId, now)
	const match = view(l, l.g, userId, now)
	if (!match) throw new GameError('GAME_NOT_FOUND')
	return match
}

function saveRoom(tx: Tx, r: Room, users: string[], notices: Notice[], writes: Write[]) {
	r.revision++
	writes.push(tx.update(room).set({ hostId: r.hostId, revision: r.revision, expiresAt: r.expiresAt, status: r.status, gameId: r.gameId }).where(eq(room.id, r.id)))
	notices.push({ users, type: 'room.updated', id: r.id, revision: r.revision })
}

function depart(tx: Tx, r: Room, members: Member[], remove: Member[], now: number, writes: Write[]) {
	if (!remove.length) return
	writes.push(tx.delete(roomMember).where(inArray(roomMember.userId, remove.map(p => p.userId))))
	const next = members.find(p => !remove.includes(p))
	if (remove.some(p => p.userId === r.hostId)) r.hostId = next?.userId ?? null
	if (!next) r.expiresAt = new Date(now + 30 * 60_000)
}

/** `actor`: the seat whose command made the change; none when the clock settled it. */
function saveGame(tx: Tx, r: Room, g: Game, members: Member[], now: number, notices: Notice[], writes: Write[], actor: number | null = null) {
	const { end, rules, missing } = g.state
	const users = members.map(p => p.userId)
	if (end || rules.outcome) {
		g.status = end ? 'abandoned' : 'finished'
		g.outcome = end ? null : rules.outcome
		g.endedAt = new Date(now)
		g.endReason = end?.reason ?? null
		r.status = 'lobby'
		if (end) depart(tx, r, members, members.filter(p => p.banned || p.seat === end.responsible || missing.some(a => a.seat === p.seat)), now, writes)
		writes.push(tx.update(roomMember).set({ ready: false }).where(eq(roomMember.roomId, r.id)))
		saveRoom(tx, r, users, notices, writes)
	}
	g.revision++
	writes.push(tx.update(game).set({ state: g.state, revision: g.revision, status: g.status, outcome: g.outcome, endedAt: g.endedAt, endReason: g.endReason }).where(eq(game.id, g.id)))
	const before = recorded.get(g)
	if (before) record(tx, g, changes(before, g.state, actor, now), now, writes)
	recorded.set(g, structuredClone(g.state))
	notices.push({ users, type: 'game.updated', id: g.id, revision: g.revision })
}

/** Settles due deadlines, presence and bans under the room lock; queues the writes. */
function settle(tx: Tx, l: Loaded, now: number, notices: Notice[], writes: Write[], recovery: boolean) {
	const { r, members } = l
	const banned = members.filter(p => p.banned)
	const current = r.status === 'playing' && l.g?.id === r.gameId ? l.g : undefined
	if (current) {
		if (synchronize(current.state, now, seatsOnline(members), banned.map(p => p.seat), recovery)) saveGame(tx, r, current, members, now, notices, writes)
	} else if (banned.length) {
		depart(tx, r, members, banned, now, writes)
		saveRoom(tx, r, members.map(p => p.userId), notices, writes)
		l.members = members.filter(p => !p.banned)
	}
}

// Timer transitions take the same room lock as every command.
export async function lockRoom(tx: Tx, id: string, notices: Notice[], recovery = false, current = shipped) {
	const l = await load(tx, { roomId: id }, true, current)
	if (!l) return
	const writes: Write[] = []
	settle(tx, l, Date.now(), notices, writes, recovery)
	await Promise.all(writes)
}

async function createRoom(tx: Tx, mode: Room['mode'], hostId: string) {
	const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
	for (let attempt = 0; attempt < 5; attempt++) {
		const code = Array.from({ length: 6 }, () => alphabet[randomInt(32)]).join('')
		const [created] = await tx.insert(room).values({ code, mode, hostId }).onConflictDoNothing().returning({ id: room.id })
		if (created) return created.id
	}
	throw new GameError('SERVICE_UNAVAILABLE')
}

/** Applies a lobby command; returns false when it changes nothing. */
function lobby(tx: Tx, userId: string, cmd: RoomCommand, l: Loaded, now: number, notices: Notice[], writes: Write[], current: Current) {
	const { r, members } = l
	const me = members.find(p => p.userId === userId)
	if (me && cmd.type === 'join') return false
	if (!me && cmd.type !== 'join' && cmd.type !== 'create') throw new GameError('NOT_ROOM_MEMBER')
	if (r.status === 'playing') throw new GameError('GAME_IN_PROGRESS')
	const capacity = seatCount(r.mode)
	const available = Array.from({ length: capacity }, (_, i) => i).filter(i => !members.some(p => p.seat === i))
	const users = members.map(p => p.userId)
	switch (cmd.type) {
		case 'create':
		case 'join':
			if (!available.length) throw new GameError('ROOM_FULL')
			writes.push(tx.insert(roomMember).values({ roomId: r.id, userId, seat: available[0]! }))
			r.hostId ??= userId
			r.expiresAt = null
			users.push(userId)
			break
		case 'leave':
			depart(tx, r, members, [me!], now, writes)
			break
		case 'seat': {
			if (cmd.seat === me!.seat) return false
			if (!available.length || (cmd.seat !== 'random' && !available.includes(cmd.seat))) throw new GameError('SEAT_TAKEN')
			const seat = cmd.seat === 'random' ? available[randomInt(available.length)]! : cmd.seat
			writes.push(tx.update(roomMember).set({ seat, ready: false }).where(eq(roomMember.userId, userId)))
			break
		}
		case 'ready':
			writes.push(tx.update(roomMember).set({ ready: cmd.ready }).where(eq(roomMember.userId, userId)))
			break
		case 'start':
		case 'rematch': {
			if (userId !== r.hostId) throw new GameError('NOT_HOST')
			if (cmd.type === 'rematch' && !r.gameId) throw new GameError('INVALID_PHASE')
			if (members.length !== capacity || members.some(p => !p.ready || !p.online)) throw new GameError('PLAYERS_NOT_READY')
			const gameId = crypto.randomUUID()
			// The match copies today's settings and keeps them to its end.
			const state = startMatch(r.mode, now, randomInt, matchConfig(current.values, current.version))
			writes.push(
				tx.insert(game).values({ id: gameId, roomId: r.id, mode: r.mode, state, settingsVersion: current.version }),
				tx.insert(gamePlayer).values(members.map(p => ({ gameId, seat: p.seat, userId: p.userId }))),
				tx.insert(gameEvent).values({ gameId, revision: 1, index: 0, at: new Date(now), active: 0, seat: me!.seat, type: 'started', data: { mode: r.mode, axes: state.rules.axes } }),
			)
			r.status = 'playing'
			r.gameId = gameId
			break
		}
	}
	saveRoom(tx, r, users, notices, writes)
	return true
}

/** The locked path: every command, and reads that must settle something first. */
export async function dispatch(tx: Tx, userId: string, req: PlayRequest, notices: Notice[], current = shipped) {
	const cmd = req.command
	const fingerprint = cmd && createHash('sha256').update(JSON.stringify(req)).digest('hex')
	let target: Target = req.resource === 'games' ? { gameId: req.id } : req.id ? { roomId: req.id } : { memberId: userId }
	let prior: typeof receipt.$inferSelect | undefined
	// Creating or joining finds its room first; a retried create returns the room it made.
	if (cmd?.type === 'create' || cmd?.type === 'join') {
		const [[earlier], [member], [found]] = await Promise.all([
			tx.select().from(receipt).where(and(eq(receipt.userId, userId), eq(receipt.actionId, cmd.actionId))),
			tx.select({ roomId: roomMember.roomId }).from(roomMember).where(eq(roomMember.userId, userId)),
			cmd.type === 'join' ? tx.select({ id: room.id }).from(room).where(and(eq(room.code, cmd.code), ne(room.status, 'expired'))) : [],
		])
		prior = earlier
		if (prior) target = { roomId: prior.roomId }
		else if (cmd.type === 'create') {
			if (member) throw new GameError('ALREADY_IN_ROOM')
			target = { roomId: await createRoom(tx, cmd.mode, userId) }
		} else {
			if (!found) throw new GameError('ROOM_NOT_FOUND')
			if (member && member.roomId !== found.id) throw new GameError('ALREADY_IN_ROOM')
			target = { roomId: found.id }
		}
	}
	const l = await load(tx, target, true, current, userId, prior ? undefined : cmd?.actionId)
	prior ??= l?.prior
	if (prior && prior.fingerprint !== fingerprint) throw new GameError('STALE_ACTION')
	const now = Date.now()
	if (!l || expired(l.r, now)) {
		if (req.resource === 'games') throw new GameError('GAME_NOT_FOUND')
		if (prior && cmd?.type === 'leave') return null
		if (req.id || cmd) throw new GameError('ROOM_NOT_FOUND')
		return null
	}
	const writes: Write[] = []
	settle(tx, l, now, notices, writes, false)
	try {
		if (cmd && !prior) {
			let changed = true
			if (req.resource === 'games') {
				const g = l.g
				const seat = l.players.find(p => p.gameId === g?.id && p.userId === userId)?.seat
				if (!g || seat === undefined) throw new GameError('GAME_NOT_FOUND')
				submit(g.state, seat, req.command!, now, randomInt)
				saveGame(tx, l.r, g, l.members, now, notices, writes, seat)
			} else {
				changed = lobby(tx, userId, req.command!, l, now, notices, writes, current)
			}
			if (changed) writes.push(tx.insert(receipt).values({ userId, roomId: l.r.id, actionId: cmd.actionId, fingerprint: fingerprint! }))
		}
	} catch (error) {
		// Settled timeouts are kept even when the command is refused.
		await Promise.all(writes)
		throw error
	}
	if (req.resource === 'games' || cmd?.type === 'leave') {
		await Promise.all(writes)
		if (cmd?.type === 'leave') return null
		const match = view(l, l.g, userId, now)
		if (!match) throw new GameError('GAME_NOT_FOUND')
		return match
	}
	// A changed lobby is read back in the same round trip as its writes, which run first.
	const [, fresh] = await Promise.all([Promise.all(writes), writes.length ? load(tx, { roomId: l.r.id }, false, current, userId) : l])
	return roomView(fresh ?? l, userId, now)
}
