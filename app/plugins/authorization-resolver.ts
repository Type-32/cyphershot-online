import { useAuthSession } from '~/composables/core/useAuthSession'

export default defineNuxtPlugin(() => {
	const { user } = useAuthSession()
	return { provide: { authorization: { resolveClientUser: () => user.value } } }
})
