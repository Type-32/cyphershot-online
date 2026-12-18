import { useAuthSession } from '~/composables/core/useAuthSession'

export default defineNuxtRouteMiddleware(async (to) => {
	const auth = useAuthSession()
	const app = useNuxtApp()
	if (!app.isHydrating || !app.payload.serverRendered) await auth.refresh()
	// Keep the target so invite links like /room/CODE survive sign-in.
	if (!auth.loggedIn.value) return navigateTo({ path: '/signin', query: { redirect: to.fullPath } })
})
