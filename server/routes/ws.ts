import { db } from '@nuxthub/db'
import { and, eq } from 'drizzle-orm'
import { defineWebSocketHandler } from 'nitro'
import { z } from 'zod'
import { activeSession } from '../db/schema'
import { checkOrigin } from '../utils/api'
import { identity } from '../utils/core/useServerAuth'
import { ensureRecovered } from '../utils/game/clock'
import { heartbeat } from '../utils/game/transport'
import { attach, detach, isCurrent, type Controller } from '../utils/live'

export default defineWebSocketHandler({
	async upgrade(request) {
		try {
			checkOrigin(request)
			const controllerId = z.uuid().parse(request.headers.get('sec-websocket-protocol'))
			const controller = { ...await identity(request), controllerId }
			await ensureRecovered()
			await db.transaction(tx => heartbeat(tx, controller))
			return { protocol: controllerId, context: { controller } }
		} catch {
			return new Response(null, { status: 403 })
		}
	},
	open(peer) {
		attach(peer, peer.context.controller as Controller)
	},
	async message(peer, message) {
		const controller = peer.context.controller as Controller
		if (!isCurrent(peer, controller) || message.text() !== 'ping') return peer.close(1008)
		const now = Date.now()
		if (now - Number(peer.context.lastPing ?? 0) < 1000) return
		peer.context.lastPing = now
		try {
			await ensureRecovered()
			await db.transaction(tx => heartbeat(tx, controller))
			peer.send('pong')
		} catch {
			peer.close(1011)
		}
	},
	async close(peer) {
		const controller = peer.context.controller as Controller
		if (!detach(peer, controller)) return
		try {
			await db.update(activeSession).set({ seenAt: null }).where(and(
				eq(activeSession.id, controller.sessionId), eq(activeSession.controllerId, controller.controllerId),
			))
		} catch {
			// Heartbeat expiry and the recovery clock also detect loss.
			console.error('Unable to record socket close')
		}
	},
})
