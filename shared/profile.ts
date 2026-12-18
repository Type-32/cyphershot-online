import { z } from 'zod'
import type { User } from './types/db'

export type Profile = Pick<User, 'id' | 'username' | 'avatarUrl' | 'role'>

export const signupSchema = z.strictObject({
	username: z.string().trim().min(1).max(32).regex(/^[^\p{Cc}]+$/u),
})

export const profilePatch = signupSchema.partial().extend({
	avatarUrl: z.url({ protocol: /^https$/ }).max(2048).nullable().optional(),
}).refine(value => value.username !== undefined || value.avatarUrl !== undefined)
