import { useAuthSession } from '~/composables/core/useAuthSession'

export default defineNuxtRouteMiddleware(async (to) => {
	const auth = useAuthSession()
	const app = useNuxtApp()
	// Once per page load: a session revoked later is caught by the next API request and the lock screen.
	if (!auth.user.value && (!app.isHydrating || !app.payload.serverRendered)) await auth.refresh()
	// Keep the target so invite links like /room/CODE survive sign-in.
	if (!auth.loggedIn.value) return navigateTo({ path: '/signin', query: { redirect: to.fullPath } })
})
