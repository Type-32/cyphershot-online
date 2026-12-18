import { isNuxtError, readBody } from 'nuxt/server'
import { GameError } from '../../../../shared/errors'
import { api, rateLimit } from '../../../utils/api'
import { login } from '../../../utils/core/useServerAuth'

export default api(async event => {
	rateLimit(event, 'login', 20)
	const body = await readBody(event).catch((error: unknown) => {
		if (isNuxtError(error) && error.status === 400) throw new GameError('INVALID_CREDENTIAL')
		throw error
	})
	return login(event, body)
})
