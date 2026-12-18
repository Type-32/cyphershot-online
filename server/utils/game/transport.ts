import { db } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { getRouterParams, readBody, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { GameError } from '../../../shared/errors'
import { matchCommand, roomCommand } from '../../../shared/rooms'
import { activeSession } from '../../db/schema'
import { rateLimit, type Tx } from '../api'
import { authorizeSession, identity } from '../core/useServerAuth'
import { publish, type Controller } from '../live'
import { ensureRecovered } from './clock'
import { dispatch, type Notice, type PlayRequest } from './store'

export async function heartbeat(tx: Tx, controller: Controller) {
	const session = await authorizeSession(tx, controller)
	if (session.controllerId !== controller.controllerId) throw new GameError('CONTROLLER_REVOKED')
	await tx.update(activeSession).set({ seenAt: new Date() }).where(eq(activeSession.id, session.id))
}

async function execute(event: RequestEvent, request: PlayRequest) {
	const auth = await identity(event)
	const controllerId = event.req.headers.get('X-Controller-ID')
	if (!controllerId) throw new GameError('CONTROLLER_REVOKED')
	await ensureRecovered()
	const notices: Notice[] = []
	const result = await db.transaction(async tx => {
		await heartbeat(tx, { ...auth, controllerId })
		try {
			return await dispatch(tx, auth.userId, request, notices)
		} catch (error) {
			// A rejected command must not roll back an already-due timeout.
			if (error instanceof GameError) return error
			throw error
		}
	})
	publish(notices)
	if (result instanceof GameError) throw result
	return result
}

async function payload(event: RequestEvent, type: string) {
	const body = z.record(z.string(), z.unknown()).parse(await readBody(event))
	return { ...body, type }
}

export async function rooms(event: RequestEvent, action?: 'create' | 'join') {
	const params = getRouterParams(event)
	const id = params.id && params.id !== 'current' ? z.uuid().parse(params.id) : undefined
	if (event.req.method === 'GET') return execute(event, { resource: 'rooms', id })
	if (action === 'join') rateLimit(event, 'join', 20)
	const type = action ?? z.enum(['ready', 'seat', 'leave', 'start', 'rematch']).parse(params.command)
	if (!action && !id) throw new GameError('ROOM_NOT_FOUND')
	const command = roomCommand.parse(await payload(event, type))
	return execute(event, { resource: 'rooms', id, command })
}

export async function games(event: RequestEvent) {
	const params = getRouterParams(event)
	const id = z.uuid().parse(params.id)
	if (event.req.method === 'GET') return execute(event, { resource: 'games', id })
	const command = matchCommand.parse(await payload(event, z.string().parse(params.command)))
	return execute(event, { resource: 'games', id, command })
}
