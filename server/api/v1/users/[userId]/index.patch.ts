import { readBody } from 'nuxt/server'
import { profilePatch } from '../../../../../shared/profile'
import { api } from '../../../../utils/api'
import { handleUser } from '../../../../utils/core/useServerUsers'

export default api(async event => handleUser(event, { type: 'editUser', patch: profilePatch.parse(await readBody(event)) }))
