import { api } from '../../../utils/api'
import { currentProfile } from '../../../utils/core/useServerUsers'

export default api(event => currentProfile(event, true))
