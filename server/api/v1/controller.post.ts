import { db } from '@nuxthub/db'
import { eq } from 'drizzle-orm'
import { activeSession } from '../../db/schema'
import { api } from '../../utils/api'
import { identity, authorizeSession } from '../../utils/core/useServerAuth'
import { ensureRecovered } from '../../utils/game/clock'
import { revoke } from '../../utils/live'

export default api(async event => {
	const auth = await identity(event)
	await ensureRecovered()
	const controllerId = crypto.randomUUID()
	const old = await db.transaction(async tx => {
		const session = await authorizeSession(tx, auth)
		await tx.update(activeSession).set({ controllerId, seenAt: new Date() }).where(eq(activeSession.id, session.id))
		return session.controllerId
	})
	if (old) revoke(auth.userId, auth.sessionId, old)
	return { controllerId }
})
