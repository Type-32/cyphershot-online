import { desc, eq, sql } from 'drizzle-orm'
import { readBody, type RequestEvent } from 'nuxt/server'
import { z } from 'zod'
import { GameError } from '../../../shared/errors'
import { changesBetween, defaultSettings, publicSettings, settingsSchema, type PublicSettings, type Settings, type SettingsChange } from '../../../shared/settings'
import { db } from '../../db/client'
import { settings, user } from '../../db/schema'
import { currentSettings, forgetSettings } from '../settings'
import { staff } from './staff'

export type SettingsVersion = { version: number, author: string | null, createdAt: string, changes: SettingsChange[] }
export type SettingsPage = { version: number | null, values: Settings, history: SettingsVersion[] }

/** Current values and the history of saves, newest first. Moderators may look. */
export async function readSettings(event: RequestEvent): Promise<SettingsPage> {
	await staff(event)
	const rows = await db.select({ version: settings.version, values: settings.values, author: user.username, createdAt: settings.createdAt })
		.from(settings).leftJoin(user, eq(user.id, settings.authorId)).orderBy(desc(settings.version)).limit(51)
	const parsed = rows.map(row => ({ ...row, values: settingsSchema.parse(row.values) }))
	return {
		version: parsed[0]?.version ?? null,
		values: parsed[0]?.values ?? defaultSettings,
		history: parsed.slice(0, 50).map((row, i) => ({
			version: row.version,
			author: row.author,
			createdAt: row.createdAt.toISOString(),
			changes: changesBetween(parsed[i + 1]?.values ?? defaultSettings, row.values),
		})),
	}
}

const saveBody = z.strictObject({ base: z.int().nullable(), values: settingsSchema })

/**
 * Saves a new version. `base` is the version the form was opened on: if someone saved in between, the save
 * is refused rather than silently undoing their change.
 */
export async function saveSettings(event: RequestEvent): Promise<SettingsPage> {
	const admin = await staff(event, 'admin')
	const { base, values } = saveBody.parse(await readBody(event))
	await db.transaction(async (tx) => {
		// Serialise saves: a second admin saving at the same moment waits here, then sees the new version.
		await tx.execute(sql`lock table settings in share row exclusive mode`)
		const [latest] = await tx.select({ version: settings.version }).from(settings).orderBy(desc(settings.version)).limit(1)
		if ((latest?.version ?? null) !== base) throw new GameError('STALE_ACTION')
		await tx.insert(settings).values({ values, authorId: admin.id })
	})
	forgetSettings()
	return readSettings(event)
}

/** The settings every player's screen needs, at once: refresh intervals and the default volume. */
export async function readPublicSettings(): Promise<PublicSettings> {
	return publicSettings((await currentSettings()).values)
}
