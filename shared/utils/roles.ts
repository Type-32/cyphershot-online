import type { Profile } from '../profile'

const rank = { user: 0, moderator: 1, admin: 2 }

export function satisfies(user: Profile & { banned?: boolean }, { minRole = 'user' }: { minRole?: Profile['role'] } = {}) {
	return !user.banned && rank[user.role] >= rank[minRole]
}
