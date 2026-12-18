import { defineWebSocketHandler } from 'nitro'
import { z } from 'zod'
import { checkOrigin } from '../utils/api'
import { identity } from '../utils/core/useServerAuth'
import { ensureRecovered } from '../utils/game/clock'
import { heartbeat } from '../utils/game/transport'
import { attach, detach, forget, isCurrent, touch, type Controller } from '../utils/live'

export default defineWebSocketHandler({
	async upgrade(request) {
		try {
			checkOrigin(request)
			const controllerId = z.uuid().parse(request.headers.get('sec-websocket-protocol'))
			const controller = { ...await identity(request), controllerId }
			await ensureRecovered()
			await heartbeat(controller)
			touch(controller.userId)
			return { protocol: controllerId, context: { controller } }
		} catch {
			return new Response(null, { status: 403 })
		}
	},
	open(peer) {
		attach(peer, peer.context.controller as Controller)
	},
	// Revocation closes superseded sockets, so a ping from the current socket only needs to refresh presence.
	message(peer, message) {
		const controller = peer.context.controller as Controller
		if (!isCurrent(peer, controller) || message.text() !== 'ping') return peer.close(1008)
		touch(controller.userId)
		peer.send('pong')
	},
	close(peer) {
		const controller = peer.context.controller as Controller
		if (detach(peer, controller)) forget(controller.userId)
	},
})
