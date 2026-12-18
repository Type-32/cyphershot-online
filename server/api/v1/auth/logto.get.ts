import { defineOAuthOidcEventHandler, replaceUserSession } from '#imports/server'
import { sendRedirect, useRuntimeConfig } from 'nuxt/server'
import { api, rateLimit } from '../../../utils/api'

const config = useRuntimeConfig()
const { clientId, clientSecret, discoveryUrl: openidConfig } = config.oauthLogto
const site = config.public.siteUrl
const failed = '/signin?enroll=failed'

const logto = defineOAuthOidcEventHandler({
	config: { clientId, clientSecret, openidConfig, scope: ['openid'], redirectURL: `${site}/api/v1/auth/logto` },
	async onSuccess(event, { user }) {
		if (!user.sub || typeof user.sub !== 'string') return sendRedirect(event, failed)
		// This short-lived proof cannot authorize profile, game or credential rotation requests.
		await replaceUserSession(event, { secure: { userId: user.sub, enrollUntil: Date.now() + 300_000 } })
		return sendRedirect(event, '/signin?enroll=1')
	},
	onError: event => sendRedirect(event, failed),
})

export default api(async event => {
	rateLimit(event, 'logto', 20)
	if (!clientId || !clientSecret || !openidConfig || !site) return sendRedirect(event, failed)
	return logto(event)
})
