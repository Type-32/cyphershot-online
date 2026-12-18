import type { z } from 'zod'
import type { Profile, profilePatch } from '../../../shared/profile'
import { useAuthSession } from './useAuthSession'

export function useMe() {
	const session = useAuthSession()
	const request = useRequestFetch()

	async function updateMe(values: z.input<typeof profilePatch>) {
		const user = session.user.value
		if (!user) throw new Error('Not authenticated')
		const updated = await request<Profile>(`/api/v1/users/${encodeURIComponent(user.id)}`, { method: 'PATCH', body: values })
		session.user.value = updated
		return updated
	}

	return { ...session, updateMe }
}
