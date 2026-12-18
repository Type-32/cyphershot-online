import { db } from '@nuxthub/db'
import { and, eq, isNotNull, lte } from 'drizzle-orm'
import { activeSession, room, roomMember, user } from '../../db/schema'
import { publish } from '../live'
import { heartbeatLimit, lockRoom, type Notice } from './store'

let recovery: Promise<void> | undefined
let presence = new Map<string, string>()

// Share a startup/recovery barrier with HTTP, so no request settles an outage as a quit.
export function ensureRecovered() {
	return recovery ??= db.transaction(async tx => {
		const notices: Notice[] = []
		await tx.update(activeSession).set({ seenAt: null }).where(isNotNull(activeSession.seenAt))
		const games = await tx.select({ id: room.id }).from(room).where(eq(room.status, 'playing'))
		for (const { id } of games) await lockRoom(tx, id, notices, true)
		return notices
	}).then(publish).catch(error => {
		recovery = undefined
		throw error
	})
}

export async function tick() {
	try {
		await ensureRecovered()
		const now = Date.now()
		await db.update(room).set({ status: 'expired' }).where(and(eq(room.status, 'lobby'), lte(room.expiresAt, new Date(now))))
		const rows = await db.select({
			id: room.id, revision: room.revision, status: room.status, userId: user.id, seen: activeSession.seenAt,
			expires: activeSession.expiresAt, banned: user.banned, banExpires: user.banExpires,
		}).from(roomMember).innerJoin(room, eq(room.id, roomMember.roomId))
			.innerJoin(user, eq(user.id, roomMember.userId)).leftJoin(activeSession, eq(activeSession.userId, user.id))
			.orderBy(room.id, roomMember.seat)
		const next = new Map<string, string>()
		for (const [id, members] of Map.groupBy(rows, p => p.id)) {
			const { revision, status } = members[0]!
			if (status === 'playing' || members.some(p => p.banned && (!p.banExpires || p.banExpires.getTime() > now))) {
				const notices: Notice[] = []
				await db.transaction(tx => lockRoom(tx, id, notices))
				publish(notices)
			}
			const online = members.filter(p => p.seen && p.seen.getTime() > now - heartbeatLimit && p.expires && p.expires.getTime() > now)
			const key = JSON.stringify(online.map(p => p.userId))
			next.set(id, key)
			if (key !== presence.get(id)) publish([{ type: 'presence', id, revision, users: members.map(p => p.userId) }])
		}
		presence = next
	} catch {
		if (recovery) console.error('Room clock unavailable; recovering before next request')
		recovery = undefined
	}
}
