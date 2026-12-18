import { db, schema } from '@nuxthub/db'
import { and, eq, exists, inArray, or } from 'drizzle-orm'
import { getRouterParam, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { userAbilities } from '../../../shared/abilities/userAbilities'
import { GameError } from '../../../shared/errors'
import type { profilePatch } from '../../../shared/profile'
import type { Tx } from '../api'
import { revoke } from '../live'
import { authorizeSession, identity, renewSession } from './useServerAuth'

const { user, activeSession, room, roomMember, gamePlayer, receipt } = schema
const fields = { id: user.id, username: user.username, role: user.role, avatarUrl: user.avatarUrl }
const userId = z.string().min(1).max(255)

async function profile(tx: Tx, id: string) {
	const [account] = await tx.select(fields).from(user).where(eq(user.id, id))
	if (!account) throw new GameError('USER_NOT_FOUND')
	return account
}

export async function currentProfile(event: RequestEvent, renew = false) {
	const auth = await identity(event)
	return db.transaction(async tx => {
		const session = await authorizeSession(tx, auth)
		if (renew) await renewSession(event, tx, session)
		return profile(tx, auth.userId)
	})
}

export async function listUsers(event: RequestEvent) {
	const auth = await identity(event)
	return db.transaction(async tx => {
		await authorizeSession(tx, auth)
		if (!userAbilities.listUsers.original(await profile(tx, auth.userId))) throw new GameError('INVALID_ROLE')
		return tx.select(fields).from(user)
	})
}

export const banBody = z.strictObject({
	banReason: z.string().trim().max(500).optional(),
	banExpires: z.iso.datetime({ offset: true }).pipe(z.coerce.date()).optional(),
})

type Action =
	| { type: 'getUser' | 'promoteUser' | 'demoteUser' | 'unbanUser' | 'deleteUser' }
	| { type: 'editUser', patch: z.output<typeof profilePatch> }
	| { type: 'banUser', ban: z.output<typeof banBody> }

export async function handleUser(event: RequestEvent, action: Action) {
	const auth = await identity(event)
	const id = userId.parse(getRouterParam(event, 'userId', { decode: true }))
	const { result, removed } = await db.transaction(async tx => {
		// Lock both accounts in a stable order when one moderator acts on another.
		if (auth.userId !== id && action.type !== 'getUser') {
			await tx.select({ id: user.id }).from(user).where(inArray(user.id, [auth.userId, id]))
				.orderBy(user.id).for('no key update')
		}
		await authorizeSession(tx, auth)
		const actor = await profile(tx, auth.userId)
		const target = auth.userId === id ? actor : await profile(tx, id)
		if (!userAbilities[action.type].original(actor, target)) throw new GameError('INVALID_ROLE')
		if (action.type === 'getUser') return { result: target }

		const where = eq(user.id, id)
		if (action.type === 'deleteUser') {
			// Only deletion must block new foreign keys until the account is gone.
			await tx.select({ id: user.id }).from(user).where(where).for('update')
			const [inUse] = await tx.select({ id: user.id }).from(user).where(and(where, or(
				exists(tx.select().from(roomMember).where(eq(roomMember.userId, id))),
				exists(tx.select().from(room).where(eq(room.hostId, id))),
				exists(tx.select().from(gamePlayer).where(eq(gamePlayer.userId, id))),
				exists(tx.select().from(receipt).where(eq(receipt.userId, id))),
			)))
			if (inUse) throw new GameError('ACCOUNT_IN_USE')
		}

		const [removed] = action.type === 'banUser' || action.type === 'deleteUser'
			? await tx.delete(activeSession).where(eq(activeSession.userId, id)).returning({ id: activeSession.id })
			: []
		if (action.type === 'deleteUser') {
			await tx.delete(user).where(where)
			return { result: target, removed }
		}
		const patch = action.type === 'editUser' ? action.patch
			: action.type === 'banUser' ? { banned: true, banReason: action.ban.banReason ?? null, banExpires: action.ban.banExpires ?? null }
			: action.type === 'unbanUser' ? { banned: false, banReason: null, banExpires: null }
			: { role: action.type === 'promoteUser' ? 'moderator' as const : 'user' as const }
		const [result] = await tx.update(user).set(patch).where(where).returning(fields)
		return { result: result!, removed }
	})
	if (removed) revoke(id, removed.id)
	return result
}
