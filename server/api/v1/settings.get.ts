import { api } from '../../utils/api'
import { readPublicSettings } from '../../utils/admin/settings'

export default api(readPublicSettings)
