import { sql, type SQL } from 'drizzle-orm'
import { getQuery, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { ranges, type Range } from '../../../shared/admin'
import { GameError } from '../../../shared/errors'
import type { Profile } from '../../../shared/profile'
import { satisfies } from '../../../shared/utils/roles'
import { identity, readSession } from '../core/useServerAuth'

/**
 * The dashboard's door: moderators may look, admins may also change things. Everyone else, signed in or
 * not, gets the same 404 as a page that does not exist.
 */
export async function staff(event: RequestEvent, minRole: 'moderator' | 'admin' = 'moderator'): Promise<Profile> {
	let profile: Profile
	try {
		profile = (await readSession(await identity(event))).profile
	} catch (error) {
		// Signed out, expired or banned: same 404. A database outage still surfaces as itself.
		if (error instanceof GameError) throw new GameError('NOT_FOUND')
		throw error
	}
	if (!satisfies(profile, { minRole: 'moderator' })) throw new GameError('NOT_FOUND')
	if (!satisfies(profile, { minRole })) throw new GameError('INVALID_ROLE')
	return profile
}

/** Today, in UTC: the dashboard counts days in UTC. */
export const today = sql`(now() at time zone 'utc')::date`

/** First day (UTC) of a range; `all` starts at the first account or activity. */
export function rangeStart(range: Range): SQL {
	if (range !== 'all') return sql`(${today} - ${Number(range) - 1}::int)`
	return sql`least(${today}, (select min(day) from user_day), (select min(("createdAt" at time zone 'utc')::date) from "user"))`
}

export function readRange(event: RequestEvent): Range {
	return z.object({ range: z.enum(ranges).default('30') }).parse(getQuery(event)).range
}
