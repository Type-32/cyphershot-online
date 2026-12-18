import { db } from '../../db/client'
import { and, eq, lte } from 'drizzle-orm'
import { game, room, roomMember, user } from '../../db/schema'
import { isOnline, publish } from '../live'
import { synchronize } from './match'
import { lockRoom, type Notice } from './store'

let recovery: Promise<void> | undefined
let presence = new Map<string, string>()

// Share a startup/recovery barrier with HTTP, so no request settles an outage as a quit.
// Presence is in memory, so after a restart everyone starts offline with a fresh recovery window.
export function ensureRecovered() {
	return recovery ??= db.transaction(async tx => {
		const notices: Notice[] = []
		const games = await tx.select({ id: room.id }).from(room).where(eq(room.status, 'playing'))
		for (const { id } of games) await lockRoom(tx, id, notices, true)
		return notices
	}).then(publish).catch(error => {
		recovery = undefined
		throw error
	})
}

async function settleRoom(id: string) {
	const notices: Notice[] = []
	await db.transaction(tx => lockRoom(tx, id, notices))
	publish(notices)
}

export async function tick() {
	try {
		await ensureRecovered()
		const now = Date.now()
		const [, rows] = await Promise.all([
			db.update(room).set({ status: 'expired' }).where(and(eq(room.status, 'lobby'), lte(room.expiresAt, new Date(now)))),
			db.select({
				id: room.id, revision: room.revision, status: room.status, userId: user.id, seat: roomMember.seat,
				banned: user.banned, banExpires: user.banExpires, state: game.state,
			}).from(roomMember).innerJoin(room, eq(room.id, roomMember.roomId)).innerJoin(user, eq(user.id, roomMember.userId))
				.leftJoin(game, and(eq(game.id, room.gameId), eq(room.status, 'playing')))
				.orderBy(room.id, roomMember.seat),
		])
		const next = new Map<string, string>()
		const due: string[] = []
		for (const [id, members] of Map.groupBy(rows, p => p.id)) {
			const { revision, state } = members[0]!
			const banned = members.filter(p => p.banned && (!p.banExpires || p.banExpires.getTime() > now)).map(p => p.seat)
			const online = members.map(() => false)
			for (const p of members) online[p.seat] = isOnline(p.userId, now)
			// Rehearse on a copy; take the room lock only when a deadline, presence or a ban changes something.
			if (state ? synchronize(structuredClone(state), now, online, banned) : banned.length) due.push(id)
			const key = JSON.stringify(members.filter(p => online[p.seat]).map(p => p.userId))
			next.set(id, key)
			if (key !== presence.get(id)) publish([{ type: 'presence', id, revision, users: members.map(p => p.userId) }])
		}
		presence = next
		await Promise.all(due.map(settleRoom))
	} catch {
		if (recovery) console.error('Room clock unavailable; recovering before next request')
		recovery = undefined
	}
}
