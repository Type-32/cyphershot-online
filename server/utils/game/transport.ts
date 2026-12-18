import { db } from '../../db/client'
import { getRouterParams, readBody, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { GameError } from '../../../shared/errors'
import { matchCommand, roomCommand } from '../../../shared/rooms'
import { rateLimit } from '../api'
import { claimControl, identity, readSession } from '../core/useServerAuth'
import { publish, revoke, touch, type Controller } from '../live'
import { ensureRecovered } from './clock'
import { dispatch, peek, type Notice, type PlayRequest } from './store'

/** Session and control check: one lock-free query, no writes. */
export async function heartbeat(controller: Controller) {
	const { session } = await readSession(controller)
	if (session.controllerId !== controller.controllerId) throw new GameError('CONTROLLER_REVOKED')
}

async function locked(userId: string, request: PlayRequest, checked?: Promise<unknown>) {
	const notices: Notice[] = []
	const result = await db.transaction(async tx => {
		// The session check overlaps the transaction's BEGIN.
		await checked
		try {
			return await dispatch(tx, userId, request, notices)
		} catch (error) {
			// A refused command must not roll back an already-due timeout.
			if (error instanceof GameError) return error
			throw error
		}
	})
	publish(notices)
	if (result instanceof GameError) throw result
	return result
}

async function execute(event: RequestEvent, request: PlayRequest) {
	const auth = await identity(event)
	const controllerId = event.req.headers.get('X-Controller-ID')
	if (!controllerId) throw new GameError('CONTROLLER_REVOKED')
	await ensureRecovered()
	// The sealed cookie names the player; presence is recorded before the reads that depend on it.
	touch(auth.userId)
	const checked = heartbeat({ ...auth, controllerId })
	if (!request.command) {
		const seen = peek(db, auth.userId, request)
		seen.catch(() => {})
		await checked
		const view = await seen
		if (view !== undefined) return view
	}
	return locked(auth.userId, request, checked)
}

/** Claims control for this tab and returns the current room, in one round trip. */
export async function start(event: RequestEvent) {
	const auth = await identity(event)
	await ensureRecovered()
	touch(auth.userId)
	const controllerId = crypto.randomUUID()
	const request: PlayRequest = { resource: 'rooms' }
	const seen = peek(db, auth.userId, request)
	seen.catch(() => {})
	const previous = await claimControl(auth, controllerId)
	if (previous) revoke(auth.userId, auth.sessionId, previous)
	const room = await seen
	return { controllerId, room: room === undefined ? await locked(auth.userId, request) : room }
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
