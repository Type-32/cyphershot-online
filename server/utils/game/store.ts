import { createHash, randomInt } from 'node:crypto'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { activeSession, game, gamePlayer, receipt, room, roomMember, user } from '../../db/schema'
import { GameError } from '../../../shared/errors'
import { seatCount } from '../../../shared/game'
import type { MatchCommand, RoomCommand, RoomView } from '../../../shared/rooms'
import type { Tx } from '../api'
import { matchView, startMatch, submit, synchronize } from './match'

export const heartbeatLimit = 15_000
export type Notice = { users: string[], type: 'room.updated' | 'game.updated' | 'presence', id: string, revision: number }
export type PlayRequest = { resource: 'rooms', id?: string, command?: RoomCommand } | { resource: 'games', id: string, command?: MatchCommand }
type Room = typeof room.$inferSelect
type Game = typeof game.$inferSelect
type Member = RoomView['members'][number] & { banned: boolean }

async function roster(tx: Tx, roomId: string, now: number) {
	const rows = await tx.select({
		userId: user.id, username: user.username, seat: roomMember.seat, ready: roomMember.ready,
		banned: user.banned, banExpires: user.banExpires, seen: activeSession.seenAt, expires: activeSession.expiresAt,
	}).from(roomMember).innerJoin(user, eq(roomMember.userId, user.id))
		.leftJoin(activeSession, eq(activeSession.userId, user.id))
		.where(eq(roomMember.roomId, roomId)).orderBy(asc(roomMember.joinedAt), asc(roomMember.userId))
	return rows.map(({ banned, banExpires, seen, expires, ...member }) => ({
		...member, banned: banned && (!banExpires || banExpires.getTime() > now),
		online: !!seen && !!expires && seen.getTime() > now - heartbeatLimit && expires.getTime() > now,
	}))
}

async function saveRoom(tx: Tx, r: Room, users: string[], notices: Notice[]) {
	r.revision++
	await tx.update(room).set({ hostId: r.hostId, revision: r.revision, expiresAt: r.expiresAt, status: r.status, gameId: r.gameId }).where(eq(room.id, r.id))
	notices.push({ users, type: 'room.updated', id: r.id, revision: r.revision })
}

async function depart(tx: Tx, r: Room, members: Member[], remove: Member[], now: number) {
	if (!remove.length) return
	await tx.delete(roomMember).where(inArray(roomMember.userId, remove.map(p => p.userId)))
	const next = members.find(p => !remove.includes(p))
	if (remove.some(p => p.userId === r.hostId)) r.hostId = next?.userId ?? null
	if (!next) r.expiresAt = new Date(now + 30 * 60_000)
}

async function saveGame(tx: Tx, r: Room, g: Game, members: Member[], now: number, notices: Notice[]) {
	const { end, rules, missing } = g.state
	const users = members.map(p => p.userId)
	if (end || rules.outcome) {
		g.status = end ? 'abandoned' : 'finished'
		g.outcome = end ? null : rules.outcome
		g.endedAt = new Date(now)
		g.endReason = end?.reason ?? null
		r.status = 'lobby'
		if (end) {
			const leaving = members.filter(p => p.banned || p.seat === end.responsible || missing.some(a => a.seat === p.seat))
			await depart(tx, r, members, leaving, now)
		}
		await tx.update(roomMember).set({ ready: false }).where(eq(roomMember.roomId, r.id))
		await saveRoom(tx, r, users, notices)
	}
	g.revision++
	await tx.update(game).set({ state: g.state, revision: g.revision, status: g.status, outcome: g.outcome, endedAt: g.endedAt, endReason: g.endReason }).where(eq(game.id, g.id))
	notices.push({ users, type: 'game.updated', id: g.id, revision: g.revision })
}

// Every mutation, including a timer transition, takes the same room lock first.
export async function lockRoom(tx: Tx, id: string, notices: Notice[], recovery = false) {
	const [r] = await tx.select().from(room).where(eq(room.id, id)).for('update')
	const now = Date.now()
	if (!r || r.status === 'expired' || (r.expiresAt && r.expiresAt.getTime() <= now)) throw new GameError('ROOM_NOT_FOUND')
	let members = await roster(tx, id, now)
	const banned = members.filter(p => p.banned)
	let current: Game | undefined
	if (r.status === 'playing') {
		const [g] = await tx.select().from(game).where(eq(game.id, r.gameId!))
		current = g!
		const online = members.map(() => false)
		for (const p of members) online[p.seat] = p.online
		if (synchronize(current.state, now, online, banned.map(p => p.seat), recovery)) {
			await saveGame(tx, r, current, members, now, notices)
			if (current.endedAt) members = await roster(tx, id, now)
		}
	} else if (banned.length) {
		await depart(tx, r, members, banned, now)
		await saveRoom(tx, r, members.map(p => p.userId), notices)
		members = members.filter(p => !p.banned)
	}
	return { r, members, current, now }
}

async function createRoom(tx: Tx, mode: Room['mode'], hostId: string) {
	const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
	for (let attempt = 0; attempt < 5; attempt++) {
		const code = Array.from({ length: 6 }, () => alphabet[randomInt(32)]).join('')
		const [created] = await tx.insert(room).values({ code, mode, hostId }).onConflictDoNothing().returning()
		if (created) return created.id
	}
	throw new GameError('SERVICE_UNAVAILABLE')
}

async function lobby(tx: Tx, userId: string, cmd: RoomCommand, r: Room, members: Member[], now: number, notices: Notice[]) {
	const me = members.find(p => p.userId === userId)
	if (me && cmd.type === 'join') return
	if (!me && cmd.type !== 'join' && cmd.type !== 'create') throw new GameError('NOT_ROOM_MEMBER')
	if (r.status === 'playing') throw new GameError('GAME_IN_PROGRESS')
	const capacity = seatCount(r.mode)
	const available = Array.from({ length: capacity }, (_, i) => i).filter(i => !members.some(p => p.seat === i))
	const users = members.map(p => p.userId)
	if (cmd.type === 'create' || cmd.type === 'join') {
		if (!available.length) throw new GameError('ROOM_FULL')
		await tx.insert(roomMember).values({ roomId: r.id, userId, seat: available[0]! })
		r.hostId ??= userId
		r.expiresAt = null
		users.push(userId)
	} else {
		switch (cmd.type) {
			case 'leave':
				await depart(tx, r, members, [me!], now)
				break
			case 'seat': {
				if (cmd.seat === me!.seat) return
				if (!available.length || (cmd.seat !== 'random' && !available.includes(cmd.seat))) throw new GameError('SEAT_TAKEN')
				const seat = cmd.seat === 'random' ? available[randomInt(available.length)]! : cmd.seat
				await tx.update(roomMember).set({ seat, ready: false }).where(eq(roomMember.userId, userId))
				break
			}
			case 'ready':
				await tx.update(roomMember).set({ ready: cmd.ready }).where(eq(roomMember.userId, userId))
				break
			case 'start':
			case 'rematch': {
				if (userId !== r.hostId) throw new GameError('NOT_HOST')
				if (cmd.type === 'rematch' && !r.gameId) throw new GameError('INVALID_PHASE')
				if (members.length !== capacity || members.some(p => !p.ready || !p.online)) throw new GameError('PLAYERS_NOT_READY')
				const state = startMatch(r.mode, now, randomInt)
				const [created] = await tx.insert(game).values({ roomId: r.id, mode: r.mode, state }).returning({ id: game.id })
				r.status = 'playing'
				r.gameId = created!.id
				await tx.insert(gamePlayer).values(members.map(p => ({ gameId: created!.id, seat: p.seat, userId: p.userId })))
				break
			}
		}
	}
	await saveRoom(tx, r, users, notices)
}

export async function dispatch(tx: Tx, userId: string, req: PlayRequest, notices: Notice[]) {
	const cmd = req.command
	const fingerprint = cmd && createHash('sha256').update(JSON.stringify(req)).digest('hex')
	const [prior] = cmd ? await tx.select().from(receipt).where(and(eq(receipt.userId, userId), eq(receipt.actionId, cmd.actionId))) : []
	if (prior && prior.fingerprint !== fingerprint) throw new GameError('STALE_ACTION')
	if (prior && cmd?.type === 'leave') return null
	let roomId = prior?.roomId ?? req.id
	if (req.resource === 'games') {
		const [p] = await tx.select({ roomId: game.roomId }).from(gamePlayer).innerJoin(game, eq(game.id, gamePlayer.gameId))
			.where(and(eq(gamePlayer.gameId, req.id), eq(gamePlayer.userId, userId)))
		if (!p) throw new GameError('GAME_NOT_FOUND')
		roomId = p.roomId
	} else if (!roomId) {
		const [member] = await tx.select().from(roomMember).where(eq(roomMember.userId, userId))
		if (cmd?.type === 'create') {
			if (member) throw new GameError('ALREADY_IN_ROOM')
			roomId = await createRoom(tx, cmd.mode, userId)
		} else if (cmd?.type === 'join') {
			const [target] = await tx.select({ id: room.id }).from(room).where(and(eq(room.code, cmd.code), ne(room.status, 'expired')))
			if (!target) throw new GameError('ROOM_NOT_FOUND')
			if (member && member.roomId !== target.id) throw new GameError('ALREADY_IN_ROOM')
			roomId = target.id
		} else if (member) roomId = member.roomId
		else return null
	}
	const { r, members, current, now } = await lockRoom(tx, roomId, notices)
	const accepted = async () => {
		await tx.insert(receipt).values({ userId, roomId, actionId: cmd!.actionId, fingerprint: fingerprint! })
	}
	if (req.resource === 'games') {
		const g = current?.id === req.id ? current : (await tx.select().from(game).where(eq(game.id, req.id)))[0]!
		const players = await tx.select({ userId: user.id, username: user.username, seat: gamePlayer.seat }).from(gamePlayer)
			.innerJoin(user, eq(user.id, gamePlayer.userId)).where(eq(gamePlayer.gameId, g.id)).orderBy(gamePlayer.seat)
		const seat = players.find(p => p.userId === userId)!.seat
		if (req.command && !prior) {
			submit(g.state, seat, req.command, now, randomInt)
			await saveGame(tx, r, g, members, now, notices)
			await accepted()
		}
		return matchView(g.state, g.id, roomId, g.revision, players, seat, now)
	}
	let rosterNow = members
	if (req.command && !prior) {
		await lobby(tx, userId, req.command, r, members, now, notices)
		await accepted()
		if (req.command.type === 'leave') return null
		rosterNow = await roster(tx, roomId, now)
	}
	if (!rosterNow.some(p => p.userId === userId)) throw new GameError('NOT_ROOM_MEMBER')
	return {
		id: r.id, code: r.code, mode: r.mode, hostId: r.hostId, revision: r.revision, serverTime: now,
		status: r.status === 'playing' ? 'playing' : 'lobby', gameId: r.gameId,
		members: rosterNow.map(({ userId, username, seat, ready, online }) => ({ userId, username, seat, ready, online })),
	} satisfies RoomView
}
