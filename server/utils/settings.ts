import { desc } from 'drizzle-orm'
import { defaultSettings, settingsSchema, type Current } from '../../shared/settings'
import { db } from '../db/client'
import { settings } from '../db/schema'

const maxAge = 10_000 // a saved change reaches every server instance within this
let cached: (Current & { at: number }) | undefined
let loading: Promise<Current> | undefined

function load() {
	return loading ??= db.select({ version: settings.version, values: settings.values }).from(settings).orderBy(desc(settings.version)).limit(1)
		.then(([row]) => {
			// A row saved by an older build may miss newer keys: the schema fills them with defaults.
			const current = row ? { version: row.version, values: settingsSchema.parse(row.values) } : { version: null, values: defaultSettings }
			cached = { ...current, at: Date.now() }
			return current
		}, (error) => {
			// Settings must never stop play: without them the game runs on the last known or shipped values.
			console.error('Unable to read settings', error)
			return cached ?? { version: null, values: defaultSettings }
		})
		.finally(() => loading = undefined)
}

/** The current settings: cached for a few seconds, refreshed in the background after that. */
export async function currentSettings(): Promise<Current> {
	if (cached && Date.now() - cached.at < maxAge) return cached
	if (cached) {
		void load()
		return cached
	}
	return load()
}

/** After a save on this instance, read the new version straight away. */
export function forgetSettings() {
	cached = undefined
}
