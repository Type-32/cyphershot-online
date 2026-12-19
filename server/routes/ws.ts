import { defineWebSocketHandler } from 'nitro'
import { z } from 'zod'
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
			await heartbeat(controller)
			return { protocol: controllerId, context: { controller } }
		} catch {
			return new Response(null, { status: 403 })
		}
	},
	open(peer) {
		attach(peer, peer.context.controller as Controller)
	},
	// The socket only announces changes. Presence comes from polls and commands, so a socket that closes on
	// one server instance can never mark a player who still polls through another one as offline.
	message(peer, message) {
		const controller = peer.context.controller as Controller
		if (!isCurrent(peer, controller) || message.text() !== 'ping') return peer.close(1008)
		peer.send('pong')
	},
	close(peer) {
		detach(peer, peer.context.controller as Controller)
	},
})
