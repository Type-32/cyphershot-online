import { db } from '../../db/client'
import { getRouterParams, readBody, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { GameError } from '../../../shared/errors'
import { matchCommand, roomCommand } from '../../../shared/rooms'
import { userDay } from '../../db/schema'
import { rateLimit } from '../api'
import { claimControl, identity, readSession, touch } from '../core/useServerAuth'
import { publish, revoke, type Controller } from '../live'
import { ensureRecovered } from './clock'
import type { Current } from '../../../shared/settings'
import { currentSettings } from '../settings'
import { dispatch, peek, type Notice, type PlayRequest } from './store'

/** Lock-free session and control check, sent together with the presence write: one round trip. */
export async function heartbeat(controller: Controller) {
	const [{ session }] = await Promise.all([readSession(controller), touch(controller)])
	if (session.controllerId !== controller.controllerId) throw new GameError('CONTROLLER_REVOKED')
}

async function locked(userId: string, request: PlayRequest, current: Current, checked?: Promise<unknown>) {
	const notices: Notice[] = []
	const result = await db.transaction(async tx => {
		// The session check overlaps the transaction's BEGIN.
		await checked
		try {
			return await dispatch(tx, userId, request, notices, current)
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
	const [, current] = await Promise.all([ensureRecovered(), currentSettings()])
	const checked = heartbeat({ ...auth, controllerId })
	if (!request.command) {
		const seen = peek(db, auth.userId, request, current)
		seen.catch(() => {})
		await checked
		const view = await seen
		if (view !== undefined) return view
	}
	return locked(auth.userId, request, current, checked)
}

/** Claims control for this tab and returns the current room, in one round trip. */
export async function start(event: RequestEvent) {
	const auth = await identity(event)
	const [, current] = await Promise.all([ensureRecovered(), currentSettings()])
	const controllerId = crypto.randomUUID()
	const request: PlayRequest = { resource: 'rooms' }
	const seen = peek(db, auth.userId, request, current)
	seen.catch(() => {})
	// Daily active players. Sent alongside the claim, so it adds no round trip; a failure never blocks play.
	const day = db.insert(userDay).values({ userId: auth.userId, day: new Date().toISOString().slice(0, 10) })
		.onConflictDoNothing().then(() => {}, error => console.error('Unable to record active day', error))
	const [previous] = await Promise.all([claimControl(auth, controllerId), day])
	if (previous) revoke(auth.userId, auth.sessionId, previous)
	const room = await seen
	return { controllerId, room: room === undefined ? await locked(auth.userId, request, current) : room }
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
