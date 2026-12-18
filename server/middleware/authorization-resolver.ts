import { defineHandler } from 'nuxt/server'
import { GameError } from '../../shared/errors'
import { currentProfile } from '../utils/core/useServerUsers'

export default defineHandler(event => {
	event.context.$authorization = {
		async resolveServerUser() {
			try {
				return await currentProfile(event)
			} catch (error) {
				if (error instanceof GameError && ['SESSION_EXPIRED', 'SESSION_REVOKED', 'ACCOUNT_BANNED'].includes(error.code)) return null
				throw error
			}
		},
	}
})
