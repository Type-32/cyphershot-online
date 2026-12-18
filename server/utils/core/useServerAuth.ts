import { clearUserSession, getUserSession, replaceUserSession } from '#imports/server'
import { schema } from '@nuxthub/db'
import { db } from '../../db/client'
import { and, eq, gt, isNotNull, lte, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { type RequestEvent, useRuntimeConfig } from 'nuxt/server'
import { GameError } from '../../../shared/errors'
import type { Tx } from '../api'
import { revoke } from '../live'
import { credentialDigest, generateAccountString, requireActiveSession } from './credentials'

const { activeSession, user, accountCredential } = schema

type Identity = { userId: string, sessionId: string }
type Session = typeof activeSession.$inferSelect

export async function identity(event: RequestEvent | Request): Promise<Identity> {
	// Reading a missing session would answer with a fresh empty session cookie, which can land after,
	// and overwrite, a sign-in that finished in parallel.
	const name = useRuntimeConfig().session.name ?? 'nuxt-auth-session'
	const cookies = ('req' in event ? event.req.headers : event.headers).get('cookie') ?? ''
	if (!cookies.split(/;\s*/).some(cookie => cookie.startsWith(`${name}=`))) throw new GameError('SESSION_EXPIRED')
	const { secure } = await getUserSession(event)
	if (!secure?.userId || !secure.sessionId) throw new GameError('SESSION_EXPIRED')
	return { userId: secure.userId, sessionId: secure.sessionId }
}

async function lockAccount(tx: Tx, userId: string) {
	const [account] = await tx.select({ banned: user.banned, banExpires: user.banExpires })
		.from(user).where(eq(user.id, userId)).for('no key update')
	if (!account) throw new GameError('SESSION_REVOKED')
	if (account.banned && (!account.banExpires || account.banExpires.getTime() > Date.now())) {
		throw new GameError('ACCOUNT_BANNED')
	}
}

export async function authorizeSession(tx: Tx, auth: Identity): Promise<Session> {
	await lockAccount(tx, auth.userId)
	const [session] = await tx.select().from(activeSession).where(eq(activeSession.userId, auth.userId)).for('update')
	return requireActiveSession(session, auth.sessionId, Date.now())
}

const notBanned = or(eq(user.banned, false), and(isNotNull(user.banExpires), lte(user.banExpires, sql`now()`)))
export const profileFields = { id: user.id, username: user.username, role: user.role, avatarUrl: user.avatarUrl }

/**
 * One query, no row locks, for reads and game commands. A logout or rotation committing meanwhile
 * applies from the next request, as if this one had arrived a moment earlier.
 */
export async function readSession(auth: Identity) {
	const [row] = await db.select({ session: activeSession, profile: profileFields, banned: user.banned, banExpires: user.banExpires })
		.from(activeSession).innerJoin(user, eq(user.id, activeSession.userId)).where(eq(activeSession.userId, auth.userId))
	if (row?.banned && (!row.banExpires || row.banExpires.getTime() > Date.now())) throw new GameError('ACCOUNT_BANNED')
	return { session: requireActiveSession(row?.session, auth.sessionId, Date.now()), profile: row!.profile }
}

/** Records that this controller was just heard from. Presence lives in the database because several server instances may answer for one room. */
export function touch(controller: Identity & { controllerId: string }) {
	return db.update(activeSession).set({ seenAt: new Date() })
		.where(and(eq(activeSession.id, controller.sessionId), eq(activeSession.controllerId, controller.controllerId)))
}

/** Makes `controllerId` this account's only controller in one statement; returns the one it replaced. */
export async function claimControl(auth: Identity, controllerId: string) {
	const previous = alias(activeSession, 'previous')
	const [row] = await db.update(activeSession).set({ controllerId, seenAt: new Date() })
		.from(previous).innerJoin(user, eq(user.id, previous.userId))
		.where(and(
			eq(activeSession.userId, auth.userId), eq(activeSession.id, auth.sessionId), eq(previous.userId, activeSession.userId),
			gt(activeSession.expiresAt, sql`now()`), notBanned,
		))
		.returning({ previous: previous.controllerId })
	if (row) return row.previous
	await readSession(auth)
	throw new GameError('SESSION_REVOKED')
}

function nextExpiry() {
	return new Date(Date.now() + useRuntimeConfig().session.maxAge! * 1000)
}

// A profile refresh renews the same session, never restoring a displaced controller.
export async function renewSession(event: RequestEvent, tx: Tx | typeof db, session: Session) {
	const expiresAt = nextExpiry()
	if (expiresAt.getTime() - session.expiresAt.getTime() < 86_400_000) return
	await tx.update(activeSession).set({ expiresAt }).where(eq(activeSession.id, session.id))
	await replaceUserSession(event, { secure: { userId: session.userId, sessionId: session.id } })
}

function digest(body: unknown) {
	const { credentialSecret, appSecret } = useRuntimeConfig()
	if (typeof appSecret !== 'string' || appSecret.length < 32 || credentialSecret === appSecret) {
		throw new GameError('SERVICE_UNAVAILABLE')
	}
	return credentialDigest(body, credentialSecret)
}

// Each operation creates or locks the account before replacing its single session.
async function startSession(event: RequestEvent, resolveAccount: (tx: Tx) => Promise<string>) {
	const sessionId = crypto.randomUUID()
	const { userId, previous } = await db.transaction(async tx => {
		const userId = await resolveAccount(tx)
		const [previous] = await tx.select({ id: activeSession.id }).from(activeSession)
			.where(eq(activeSession.userId, userId)).for('update')
		const session = { id: sessionId, expiresAt: nextExpiry(), controllerId: null, seenAt: null }
		await tx.insert(activeSession).values({ userId, ...session })
			.onConflictDoUpdate({ target: activeSession.userId, set: session })
		return { userId, previous }
	})
	if (previous) revoke(userId, previous.id)
	await replaceUserSession(event, { secure: { userId, sessionId } })
}

export async function login(event: RequestEvent, body: unknown) {
	const match = eq(accountCredential.digest, digest(body))
	await startSession(event, async tx => {
		const [credential] = await tx.select({ userId: accountCredential.userId }).from(accountCredential).where(match)
		if (!credential) throw new GameError('INVALID_CREDENTIAL')
		await lockAccount(tx, credential.userId)
		// A rotation may have committed while waiting for the account lock.
		const [current] = await tx.select({ userId: accountCredential.userId }).from(accountCredential)
			.where(and(match, eq(accountCredential.userId, credential.userId)))
		if (!current) throw new GameError('INVALID_CREDENTIAL')
		return credential.userId
	})
	return { ok: true }
}

export async function issueCredential(event: RequestEvent, request: { username: string } | { enroll: string } | { rotate: Identity }) {
	const accountString = generateAccountString()
	const hash = digest({ accountString })
	await startSession(event, async tx => {
		if ('rotate' in request) {
			const { userId } = await authorizeSession(tx, request.rotate)
			await tx.update(accountCredential).set({ digest: hash, updatedAt: new Date() })
				.where(eq(accountCredential.userId, userId))
			return userId
		}
		const userId = 'enroll' in request ? request.enroll : crypto.randomUUID()
		if ('username' in request) {
			await tx.insert(user).values({ id: userId, username: request.username })
		} else {
			await lockAccount(tx, userId)
		}
		const [created] = await tx.insert(accountCredential).values({ userId, digest: hash })
			.onConflictDoNothing({ target: accountCredential.userId }).returning({ id: accountCredential.userId })
		if (!created) throw new GameError('INVALID_CREDENTIAL')
		return userId
	})
	return { accountString }
}

export async function logout(event: RequestEvent) {
	const { secure } = await getUserSession(event)
	if (secure?.sessionId) {
		const [removed] = await db.delete(activeSession).where(and(
			eq(activeSession.userId, secure.userId), eq(activeSession.id, secure.sessionId),
		)).returning({ id: activeSession.id })
		if (removed) revoke(secure.userId, removed.id)
	}
	await clearUserSession(event)
	return { ok: true }
}
