import { useAuthSession } from '~/composables/core/useAuthSession'

export default defineNuxtRouteMiddleware(async (to) => {
	const auth = useAuthSession()
	const app = useNuxtApp()
	if (!app.isHydrating || !app.payload.serverRendered) await auth.refresh()
	if (auth.loggedIn.value) return navigateTo(safeRedirect(to.query.redirect))
})
