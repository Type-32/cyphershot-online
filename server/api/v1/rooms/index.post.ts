import { api } from '../../../utils/api'
import { rooms } from '../../../utils/game/transport'

export default api(event => rooms(event, 'create'))
