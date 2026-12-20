/** The dashboard is for moderators and admins; for everyone else it does not exist. */
export default defineNuxtRouteMiddleware(async () => {
	const auth = useAuthSession()
	if (!auth.user.value) await auth.refresh()
	if (!auth.user.value || !satisfies(auth.user.value, { minRole: 'moderator' })) {
		throw createError({ status: 404, statusText: 'Page not found', fatal: true })
	}
})
