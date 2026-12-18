import type { Profile } from '../../../shared/profile'

export function useAuthSession() {
	const user = useState<Profile | null>('auth.user', () => null)
	const request = useRequestFetch()
	const event = useRequestEvent()

	async function refresh() {
		if (event) {
			event.res.headers.set('Cache-Control', 'no-store')
			if (!event.req.headers.has('cookie')) return user.value = null
		}
		const response = await request.raw<Profile>('/api/v1/users/me', { retry: false, ignoreResponseError: true })
		if (response.status === 401 || response.status === 403) return user.value = null
		if (!response.ok || !response._data) throw createError({ status: response.status, message: 'Could not load your account.' })
		// Internal SSR requests do not relay a renewed cookie to the browser.
		if (event) for (const cookie of response.headers.getSetCookie()) event.res.headers.append('set-cookie', cookie)
		return user.value = response._data
	}

	async function signOut() {
		await request('/api/v1/auth/logout', { method: 'POST' })
		user.value = null
		await navigateTo('/signin', { replace: true })
	}

	return { user, loggedIn: computed(() => !!user.value), refresh, signOut }
}
