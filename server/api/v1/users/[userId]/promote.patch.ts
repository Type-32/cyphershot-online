import { api } from '../../../../utils/api'
import { handleUser } from '../../../../utils/core/useServerUsers'

export default api(event => handleUser(event, { type: 'promoteUser' }))
