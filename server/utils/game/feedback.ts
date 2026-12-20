import { and, eq, isNull } from 'drizzle-orm'
import { getRouterParam, readBody, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { feedbackBody, type FeedbackStatus } from '../../../shared/feedback'
import { GameError } from '../../../shared/errors'
import { db } from '../../db/client'
import { feedback, game, gamePlayer, user } from '../../db/schema'
import { rateLimit } from '../api'
import { identity, readSession } from '../core/useServerAuth'

/** Session, seat in the match and what was already answered, read together. */
async function context(event: RequestEvent) {
	const auth = await identity(event)
	const gameId = z.uuid().parse(getRouterParam(event, 'id'))
	const [, [seat], [given], [account]] = await Promise.all([
		readSession(auth),
		db.select({ status: game.status }).from(gamePlayer).innerJoin(game, eq(game.id, gamePlayer.gameId))
			.where(and(eq(gamePlayer.gameId, gameId), eq(gamePlayer.userId, auth.userId))),
		db.select({ gameId: feedback.gameId }).from(feedback).where(and(eq(feedback.gameId, gameId), eq(feedback.userId, auth.userId))),
		db.select({ similar: user.similarGames }).from(user).where(eq(user.id, auth.userId)),
	])
	if (!seat) throw new GameError('GAME_NOT_FOUND')
	return { userId: auth.userId, gameId, status: seat.status, given: !!given, askSimilar: account?.similar == null }
}

export async function feedbackStatus(event: RequestEvent): Promise<FeedbackStatus> {
	const { given, askSimilar } = await context(event)
	return { given, askSimilar }
}

/** Saves (or replaces) this player's feedback on an ended match; answers the once-per-account question. */
export async function sendFeedback(event: RequestEvent): Promise<FeedbackStatus> {
	rateLimit(event, 'feedback', 30)
	const body = feedbackBody.parse(await readBody(event))
	const { userId, gameId, status, askSimilar } = await context(event)
	if (status === 'playing') throw new GameError('INVALID_PHASE')
	const { similar, ...answers } = body
	const row = { ...answers, comment: answers.comment || null }
	await Promise.all([
		db.insert(feedback).values({ gameId, userId, ...row }).onConflictDoUpdate({ target: [feedback.gameId, feedback.userId], set: row }),
		askSimilar && similar ? db.update(user).set({ similarGames: similar }).where(and(eq(user.id, userId), isNull(user.similarGames))) : null,
	])
	return { given: true, askSimilar: askSimilar && !similar }
}
