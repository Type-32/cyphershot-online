import { readBody } from 'nuxt/server'
import { signupSchema } from '../../../../shared/profile'
import { api, rateLimit } from '../../../utils/api'
import { issueCredential } from '../../../utils/core/useServerAuth'

export default api(async event => {
	rateLimit(event, 'signup', 10)
	return issueCredential(event, signupSchema.parse(await readBody(event)))
})
