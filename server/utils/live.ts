import type { Peer } from 'crossws'
import type { Notice } from './game/store'

export type Controller = { userId: string, sessionId: string, controllerId: string }
const connections = new Map<string, { peer: Peer, controller: Controller }>()

export function attach(peer: Peer, controller: Controller) {
	const old = connections.get(controller.userId)
	connections.set(controller.userId, { peer, controller })
	old?.peer.close(4001, 'Superseded')
}

export function isCurrent(peer: Peer, controller: Controller) {
	return connections.get(controller.userId)?.peer === peer
}

export function detach(peer: Peer, controller: Controller) {
	if (!isCurrent(peer, controller)) return false
	return connections.delete(controller.userId)
}

export function revoke(userId: string, sessionId: string, controllerId?: string) {
	const old = connections.get(userId)
	if (!old || old.controller.sessionId !== sessionId || (controllerId && old.controller.controllerId !== controllerId)) return
	connections.delete(userId)
	old.peer.close(4001, controllerId ? 'CONTROLLER_REVOKED' : 'SESSION_REVOKED')
}

export function publish(notices: Notice[]) {
	for (const { users, ...message } of notices) {
		for (const userId of users) {
			const connection = connections.get(userId)
			if (!connection) continue
			try {
				connection.peer.send(message)
			} catch {
				// The mutation is committed. The next poll/reconnect reads the current revision.
				detach(connection.peer, connection.controller)
			}
		}
	}
}
