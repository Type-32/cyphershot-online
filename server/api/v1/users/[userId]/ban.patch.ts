import { readBody } from 'nuxt/server'
import { api } from '../../../../utils/api'
import { banBody, handleUser } from '../../../../utils/core/useServerUsers'

export default api(async event => handleUser(event, { type: 'banUser', ban: banBody.parse(await readBody(event) ?? {}) }))
