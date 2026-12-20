import { z } from 'zod'
import { deck } from './game'

const int = (fallback: number, min: number, max: number) => z.int().min(min).max(max).default(fallback)
const word = z.string().trim().min(1).max(24).regex(/^\p{L}[\p{L}\p{M}' -]*$/u)

/**
 * Everything the dashboard can tune, with its bounds. Durations are seconds unless named `…Ms`. Defaults are
 * the values the game shipped with, so an empty settings table plays exactly as before.
 */
export const settingsSchema = z.object({
	timers: z.object({
		inactivity: int(120, 30, 900),
		warning: int(90, 10, 890),
		reconnect: int(120, 15, 900),
		pauseDelay: int(5, 0, 60),
	}).default({ inactivity: 120, warning: 90, reconnect: 120, pauseDelay: 5 }),
	presence: z.object({
		offline: int(15, 6, 120),
		pollMatch: int(2, 1, 30),
		pollLobby: int(5, 1, 60),
	}).default({ offline: 15, pollMatch: 2, pollLobby: 5 }),
	rounds: z.object({
		count: int(3, 1, 9),
		tiebreak: z.boolean().default(true),
	}).default({ count: 3, tiebreak: true }),
	clue: z.object({
		words: int(3, 1, 6),
		length: int(80, 10, 200),
	}).default({ words: 3, length: 80 }),
	/** Points per side of the board. */
	grid: z.object({ size: int(6, 4, 8) }).default({ size: 6 }),
	cards: z.array(z.object({ low: word, high: word, enabled: z.boolean() })).min(2).max(100)
		.default(deck.map(([low, high]) => ({ low, high, enabled: true }))),
	feel: z.object({
		sendMs: int(3200, 0, 10_000),
		receiveMs: int(1800, 0, 10_000),
		impactMs: int(2200, 600, 6000),
	}).default({ sendMs: 3200, receiveMs: 1800, impactMs: 2200 }),
	/** Default volume in %, until a player picks their own. */
	volume: int(80, 0, 100),
})
	.refine(s => s.timers.warning < s.timers.inactivity, { path: ['timers', 'warning'], message: 'The warning must come before the inactivity limit.' })
	.refine(s => s.presence.offline >= 2 * Math.max(s.presence.pollMatch, s.presence.pollLobby), { path: ['presence', 'offline'], message: 'Offline must be at least twice the slowest refresh, or players flicker offline.' })
	.refine(s => s.cards.filter(card => card.enabled).length >= 2, { path: ['cards'], message: 'At least two cards must stay on.' })

export type Settings = z.infer<typeof settingsSchema>
export const defaultSettings: Settings = settingsSchema.parse({})
/** The settings in force and their version; null while none were ever saved. */
export type Current = { version: number | null, values: Settings }

/** What a match copies when it starts and plays on to its end. */
export type MatchConfig = {
	version: number | null
	rounds: number
	tiebreak: boolean
	clueWords: number
	clueLength: number
	cards: (readonly [string, string])[]
	grid: number
	inactivityMs: number
	warningMs: number
	reconnectMs: number
	pauseDelayMs: number
	feel: Settings['feel']
}

export function matchConfig(settings: Settings, version: number | null = null): MatchConfig {
	const { timers, rounds, clue, cards, grid, feel } = settings
	return {
		version,
		rounds: rounds.count,
		tiebreak: rounds.tiebreak,
		clueWords: clue.words,
		clueLength: clue.length,
		cards: cards.filter(card => card.enabled).map(card => [card.low, card.high] as const),
		grid: grid.size,
		inactivityMs: timers.inactivity * 1000,
		warningMs: timers.warning * 1000,
		reconnectMs: timers.reconnect * 1000,
		pauseDelayMs: timers.pauseDelay * 1000,
		feel,
	}
}

/** Matches started before settings existed play on the original values. */
export const legacyConfig = matchConfig(defaultSettings)

/** The part of a match's settings its players' screens need. */
export type ClientConfig = Pick<MatchConfig, 'rounds' | 'tiebreak' | 'clueWords' | 'clueLength' | 'grid' | 'reconnectMs' | 'feel'>
export const clientConfig = ({ rounds, tiebreak, clueWords, clueLength, grid, reconnectMs, feel }: MatchConfig): ClientConfig => ({ rounds, tiebreak, clueWords, clueLength, grid, reconnectMs, feel })

export type SettingsChange = { path: string, from: string, to: string }
const cardsOn = (s: Settings) => s.cards.filter(card => card.enabled).map(card => `${card.low}–${card.high}`)

/** What one save changed, as `group.key: old → new`. Cards are summarised as switched on or off. */
export function changesBetween(before: Settings, after: Settings): SettingsChange[] {
	const changes: SettingsChange[] = []
	for (const group of Object.keys(after) as (keyof Settings)[]) {
		if (group === 'cards') continue
		const a = before[group]
		const b = after[group]
		if (typeof b !== 'object') {
			if (a !== b) changes.push({ path: group, from: String(a), to: String(b) })
			continue
		}
		for (const [key, value] of Object.entries(b)) {
			const old = (a as Record<string, unknown>)[key]
			if (old !== value) changes.push({ path: `${group}.${key}`, from: String(old), to: String(value) })
		}
	}
	const [was, now] = [cardsOn(before), cardsOn(after)]
	const added = now.filter(card => !was.includes(card))
	const removed = was.filter(card => !now.includes(card))
	if (added.length) changes.push({ path: 'cards.on', from: '', to: added.join(', ') })
	if (removed.length) changes.push({ path: 'cards.off', from: removed.join(', '), to: '' })
	return changes
}

/** Settings that apply at once, read by every client. */
export type PublicSettings = { pollMatchMs: number, pollLobbyMs: number, volume: number }
export const publicSettings = ({ presence, volume }: Settings): PublicSettings => ({ pollMatchMs: presence.pollMatch * 1000, pollLobbyMs: presence.pollLobby * 1000, volume })
