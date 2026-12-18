import { getUserSession } from '#imports/server'
import { GameError } from '../../../../shared/errors'
import { api, rateLimit } from '../../../utils/api'
import { issueCredential } from '../../../utils/core/useServerAuth'

export default api(async event => {
	rateLimit(event, 'enroll', 10)
	const { secure } = await getUserSession(event)
	if (!secure?.enrollUntil || secure.enrollUntil <= Date.now()) throw new GameError('INVALID_CREDENTIAL')
	return issueCredential(event, { enroll: secure.userId })
})
