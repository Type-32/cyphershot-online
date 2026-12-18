import { createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { GameError } from '../../../shared/errors'

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const loginBody = z.strictObject({ accountString: z.string().max(128) })

export function generateAccountString() {
	let value = ''
	for (const byte of randomBytes(24)) {
		if (value.length % 5 === 4) value += '-'
		value += alphabet[byte & 31]
	}
	return value
}

export function credentialDigest(body: unknown, secret: string) {
	const input = loginBody.safeParse(body)
	const value = input.data?.accountString.replace(/[ -]/g, '')
	// Reject non-ASCII before case folding (e.g. ß would become SS).
	if (!value || !/^[0-9A-HJKMNP-TV-Z]{24}$/i.test(value)) throw new GameError('INVALID_CREDENTIAL')
	if (typeof secret !== 'string' || secret.length < 32) throw new GameError('SERVICE_UNAVAILABLE')
	return createHmac('sha256', secret).update(value.toUpperCase()).digest('hex')
}

export function requireActiveSession<T extends { id: string, expiresAt: Date }>(session: T | undefined, sessionId: string, now: number): T {
	if (!session || session.id !== sessionId) throw new GameError('SESSION_REVOKED')
	if (session.expiresAt.getTime() <= now) throw new GameError('SESSION_EXPIRED')
	return session
}
