import { expect, test } from 'bun:test'
import { createHmac } from 'node:crypto'
import { credentialDigest, generateAccountString, requireActiveSession } from '../server/utils/core/credentials'
import { userAbilities } from '../shared/abilities/userAbilities'
import { GameError } from '../shared/errors'
import { profilePatch, signupSchema } from '../shared/profile'

const secret = 'test-only-key'.repeat(3)
const canonical = '0123456789ABCDEFGHJKMNPQ'

test('account strings use six groups of four Crockford symbols and round-trip without separators', () => {
	const accountString = generateAccountString()
	expect(accountString).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(?:-[0-9A-HJKMNP-TV-Z]{4}){5}$/)
	expect(credentialDigest({ accountString }, secret)).toBe(
		credentialDigest({ accountString: accountString.replaceAll('-', '').toLowerCase() }, secret),
	)
})

test('digest is keyed over canonical characters and rejects missing secrets', () => {
	const input = { accountString: ' 0123-4567 89ab-Cdef ghjk-mnpq ' }
	const hash = createHmac('sha256', secret).update(canonical).digest('hex')
	expect(credentialDigest(input, secret)).toBe(hash)
	expect(credentialDigest(input, secret + 'other')).not.toBe(hash)
	expect(() => credentialDigest(input, '')).toThrow(new GameError('SERVICE_UNAVAILABLE'))
})

test('all malformed login inputs use the same public error, including ambiguous and non-ASCII symbols', () => {
	for (const accountString of [null, 1, {}, '', canonical + '0', canonical.slice(1), ...['I', 'L', 'o', 'U', '\t', 'ſ'].map(c => c + canonical.slice(1)), 'ß' + canonical.slice(2)]) {
		expect(() => credentialDigest({ accountString }, secret)).toThrow(new GameError('INVALID_CREDENTIAL'))
	}
})

test('a logout, a device handoff and the exact expiry instant invalidate the previous sealed identity', () => {
	const session = { id: 'current', expiresAt: new Date(1000) }
	expect(() => requireActiveSession(undefined, 'current', 999)).toThrow(new GameError('SESSION_REVOKED'))
	expect(() => requireActiveSession(session, 'former', 999)).toThrow(new GameError('SESSION_REVOKED'))
	expect(requireActiveSession(session, 'current', 999)).toBe(session)
	expect(() => requireActiveSession(session, 'current', 1000)).toThrow(new GameError('SESSION_EXPIRED'))
})

test('profile input cannot change account ownership, roles, moderation or credentials', () => {
	expect(signupSchema.parse({ username: '  Dusk ' })).toEqual({ username: 'Dusk' })
	expect(profilePatch.parse({ avatarUrl: null })).toEqual({ avatarUrl: null })
	for (const field of ['role', 'id', 'banned', 'banExpires', 'email', 'digest', 'accountString', 'sessionId']) {
		const input = { username: 'Dusk', [field]: 'admin' }
		expect(signupSchema.safeParse(input).success).toBe(false)
		expect(profilePatch.safeParse(input).success).toBe(false)
	}
	for (const input of [{}, { username: '   ' }, { username: 'x\0y' }, { avatarUrl: 'javascript:alert(1)' }]) {
		expect(profilePatch.safeParse(input).success).toBe(false)
	}
})

test('players can edit their own profile without email but cannot edit or moderate another account', () => {
	const player = { id: '1', username: 'Sun', avatarUrl: null, role: 'user' } as const
	const other = { ...player, id: '2' }
	expect(userAbilities.editUser.original(player, player)).toBe(true)
	expect(userAbilities.editUser.original(player, other)).toBe(false)
	expect(userAbilities.banUser.original(player, other)).toBe(false)
	expect(userAbilities.promoteUser.original(player, other)).toBe(false)
	const moderator = { ...player, role: 'moderator' } as const
	expect(userAbilities.banUser.original(moderator, other)).toBe(true)
	expect(userAbilities.banUser.original(moderator, { ...other, role: 'admin' })).toBe(false)
})
