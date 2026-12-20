import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql, type SQL } from 'drizzle-orm'
import { getQuery, getRouterParam, readBody, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { deleteBody, grantBody, matchPage, matchQuery, type MatchDetail, type MatchRow, type StaffMember } from '../../../shared/admin'
import { GameError } from '../../../shared/errors'
import { db } from '../../db/client'
import { feedback, game, gameEvent, gamePlayer, user } from '../../db/schema'
import { staff } from './staff'

// Drizzle writes a bare "id" in a single-table select; inside these subqueries that would mean the joined user's id.
const gameId = sql.raw('"game"."id"')
const row = {
	id: game.id, mode: game.mode, status: game.status, outcome: game.outcome, endReason: game.endReason,
	startedAt: game.startedAt, endedAt: game.endedAt, settingsVersion: game.settingsVersion,
	rounds: sql<number>`(${game.state}->'rules'->>'round')::int`,
	scores: sql<[number, number]>`${game.state}->'rules'->'scores'`,
	players: sql<string[]>`array(select u.username from game_player p join "user" u on u.id = p."userId" where p."gameId" = ${gameId} order by p.seat)`,
	durationMs: sql<number | null>`(select e.active from game_event e where e."gameId" = ${gameId} and e.type in ('finished', 'abandoned') limit 1)`,
	letters: sql<number>`(select count(*)::int from feedback f where f."gameId" = ${gameId})`,
}

/** Newest first, 25 a page, filtered by mode, status and start day (UTC). */
export async function listMatches(event: RequestEvent): Promise<{ items: MatchRow[], total: number }> {
	await staff(event)
	const q = matchQuery.parse(getQuery(event))
	const day = (date: string) => sql`${date}::timestamp at time zone 'utc'`
	const where = and(...[
		q.mode && eq(game.mode, q.mode),
		q.status && eq(game.status, q.status),
		q.from && gte(game.startedAt, day(q.from) as SQL<Date>),
		q.to && lt(game.startedAt, sql`${day(q.to)} + interval '1 day'` as SQL<Date>),
		q.version === 0 ? isNull(game.settingsVersion) : q.version && eq(game.settingsVersion, q.version),
	].filter((part): part is SQL => !!part))
	const [items, [count]] = await Promise.all([
		db.select(row).from(game).where(where).orderBy(desc(game.startedAt)).limit(matchPage).offset((q.page - 1) * matchPage),
		db.select({ total: sql<number>`count(*)::int` }).from(game).where(where),
	])
	return { items: items as unknown as MatchRow[], total: count?.total ?? 0 }
}

/** One match for the replay: its players, every timeline event in order, and its feedback. */
export async function getMatch(event: RequestEvent): Promise<MatchDetail> {
	await staff(event)
	const id = z.uuid().parse(getRouterParam(event, 'id'))
	const [[match], players, events, letters] = await Promise.all([
		db.select({ ...row, grid: sql<number>`coalesce((${game.state}->'rules'->'config'->>'grid')::int, 6)` }).from(game).where(eq(game.id, id)),
		db.select({ seat: gamePlayer.seat, username: user.username, userId: user.id }).from(gamePlayer).innerJoin(user, eq(user.id, gamePlayer.userId)).where(eq(gamePlayer.gameId, id)).orderBy(asc(gamePlayer.seat)),
		db.select({ revision: gameEvent.revision, index: gameEvent.index, at: gameEvent.at, active: gameEvent.active, seat: gameEvent.seat, type: gameEvent.type, data: gameEvent.data })
			.from(gameEvent).where(eq(gameEvent.gameId, id)).orderBy(asc(gameEvent.revision), asc(gameEvent.index)),
		db.select({
			username: user.username, fun: feedback.fun, difficulty: feedback.difficulty, clues: feedback.clues, guessing: feedback.guessing,
			pace: feedback.pace, effects: feedback.effects, problems: feedback.problems, comment: feedback.comment, createdAt: feedback.createdAt,
		}).from(feedback).innerJoin(user, eq(user.id, feedback.userId)).where(eq(feedback.gameId, id)).orderBy(asc(feedback.createdAt)),
	])
	if (!match) throw new GameError('GAME_NOT_FOUND')
	return { match, players, events, feedback: letters } as unknown as MatchDetail
}

/** Deletes ended matches with their timeline, players and feedback. Running matches are skipped. */
export async function deleteMatches(event: RequestEvent) {
	await staff(event, 'admin')
	const { ids } = deleteBody.parse(await readBody(event))
	const deleted = await db.transaction(async (tx) => {
		const ended = (await tx.select({ id: game.id }).from(game).where(and(inArray(game.id, ids), ne(game.status, 'playing'))).for('update')).map(g => g.id)
		if (!ended.length) return 0
		// The timeline and feedback go with the match (on delete cascade); players do not.
		await tx.delete(gamePlayer).where(inArray(gamePlayer.gameId, ended))
		await tx.delete(game).where(inArray(game.id, ended))
		return ended.length
	})
	return { deleted }
}

const staffFields = { id: user.id, username: user.username, role: user.role, avatarUrl: user.avatarUrl, createdAt: user.createdAt }

/** Only the accounts that can open the dashboard: admins and moderators. */
export async function listStaff(event: RequestEvent): Promise<StaffMember[]> {
	await staff(event)
	const rows = await db.select(staffFields).from(user).where(inArray(user.role, ['admin', 'moderator'])).orderBy(asc(user.role), asc(user.username))
	return rows as unknown as StaffMember[]
}

/** Makes a player a moderator, by the account ID they copied from their account page. */
export async function grantAccess(event: RequestEvent): Promise<StaffMember> {
	await staff(event, 'admin')
	const { userId } = grantBody.parse(await readBody(event))
	const [granted] = await db.update(user).set({ role: 'moderator' }).where(and(eq(user.id, userId), eq(user.role, 'user'))).returning(staffFields)
	if (granted) return granted as unknown as StaffMember
	const [existing] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId))
	throw new GameError(existing ? 'INVALID_ROLE' : 'USER_NOT_FOUND')
}

/** Takes a moderator's access away. Admins are changed only in the database. */
export async function revokeAccess(event: RequestEvent) {
	await staff(event, 'admin')
	const userId = z.string().min(1).max(255).parse(getRouterParam(event, 'userId'))
	const [revoked] = await db.update(user).set({ role: 'user' }).where(and(eq(user.id, userId), eq(user.role, 'moderator'))).returning({ id: user.id })
	if (!revoked) throw new GameError('USER_NOT_FOUND')
	return { ok: true }
}
