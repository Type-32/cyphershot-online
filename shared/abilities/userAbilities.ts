import { defineAbility } from 'nuxt-authorization/utils'
import type { Profile } from '../profile'
import { satisfies } from '../utils/roles'

function canModerate(user: Profile, target: Profile) {
	return user.id !== target.id && target.role !== 'admin' &&
		satisfies(user, { minRole: target.role === 'moderator' ? 'admin' : 'moderator' })
}

export const userAbilities = {
	listUsers: defineAbility((user: Profile) => satisfies(user, { minRole: 'admin' })),
	getUser: defineAbility((user: Profile) => satisfies(user)),
	editUser: defineAbility((user: Profile, target: Profile) =>
		satisfies(user) && (user.id === target.id || user.role === 'admin')),
	deleteUser: defineAbility((user: Profile, target: Profile) =>
		satisfies(user, { minRole: 'admin' }) && user.id !== target.id),
	promoteUser: defineAbility((user: Profile, target: Profile) =>
		target.role === 'user' && canModerate(user, target)),
	demoteUser: defineAbility((user: Profile, target: Profile) =>
		target.role === 'moderator' && canModerate(user, target)),
	banUser: defineAbility(canModerate),
	unbanUser: defineAbility(canModerate),
}
