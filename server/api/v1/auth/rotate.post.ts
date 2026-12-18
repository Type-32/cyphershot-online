import { readBody } from 'nuxt/server'
import { z } from 'zod'
import { api } from '../../../utils/api'
import { identity, issueCredential } from '../../../utils/core/useServerAuth'

const confirmation = z.strictObject({ confirm: z.literal(true) })

export default api(async event => {
	const rotate = await identity(event)
	confirmation.parse(await readBody(event))
	return issueCredential(event, { rotate })
})
