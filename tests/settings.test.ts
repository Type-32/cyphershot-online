import { expect, test } from 'bun:test'
import { deck } from '../shared/game'
import { changesBetween, defaultSettings, legacyConfig, matchConfig, settingsSchema, type Settings } from '../shared/settings'
import { applyMove, createRules } from '../server/utils/game/rules'
import { matchView, startMatch, synchronize } from '../server/utils/game/match'

const actionId = crypto.randomUUID()
const tweak = (change: (s: Settings) => void) => {
	const s = structuredClone(defaultSettings)
	change(s)
	return s
}

test('the shipped settings are exactly what the game played before settings existed', () => {
	expect(defaultSettings.cards.map(card => [card.low, card.high])).toEqual(deck.map(card => [...card]))
	expect(legacyConfig).toMatchObject({ rounds: 3, tiebreak: true, clueWords: 3, clueLength: 80, inactivityMs: 120_000, warningMs: 90_000, reconnectMs: 120_000, pauseDelayMs: 5000 })
	// A version saved by an older build, missing newer keys, reads with defaults for them.
	expect(settingsSchema.parse({ rounds: { count: 5, tiebreak: false } })).toMatchObject({ rounds: { count: 5 }, clue: { words: 3 } })
})

test('out-of-range and contradictory settings are refused', () => {
	const refused = (change: (s: Settings) => void) => settingsSchema.safeParse(tweak(change)).success
	expect(refused(s => s.timers.inactivity = 10)).toBe(false)
	expect(refused(s => s.timers.warning = s.timers.inactivity)).toBe(false)
	expect(refused(s => s.presence.pollMatch = 10)).toBe(false) // offline 15 s < twice the refresh: players would flicker
	expect(refused(s => s.cards.forEach((card, i) => card.enabled = i === 0))).toBe(false)
	expect(refused(s => s.cards[0]!.low = 'h0t')).toBe(false)
	expect(refused(s => s.rounds.count = 5)).toBe(true)
})

test('a match plays on the settings it started with: rounds, tiebreak, clue limits and cards', () => {
	const random = () => 0
	const config = matchConfig(tweak((s) => {
		s.rounds = { count: 1, tiebreak: false }
		s.clue.words = 1
		s.cards.forEach((card, i) => card.enabled = i >= 16)
	}), 4)
	const rules = createRules('classic', random, config)
	// Only the cards switched on are drawn.
	expect([rules.axes.x, rules.axes.y]).toEqual([deck[16], deck[17]])
	for (let seat = 0; seat < 4; seat++) applyMove(rules, seat, { type: 'accept', drawId: 1, actionId }, random)
	expect(() => applyMove(rules, 0, { type: 'clue', clue: 'Two words', round: 1, actionId }, random)).toThrow('INVALID_CLUE')
	applyMove(rules, 0, { type: 'clue', clue: 'Ice', round: 1, actionId }, random)
	applyMove(rules, 2, { type: 'clue', clue: 'Fog', round: 1, actionId }, random)
	applyMove(rules, 1, { type: 'guess', point: { x: 5, y: 5 }, round: 1, actionId }, random)
	applyMove(rules, 3, { type: 'guess', point: { x: 5, y: 5 }, round: 1, actionId }, random)
	// One round, tied at 0–0, no tiebreak: a draw at once.
	expect(rules).toMatchObject({ phase: 'finished', outcome: 'draw', round: 1 })

	// Timers come from the match too, and show in the view its players get.
	const m = startMatch('coop', 0, random, matchConfig(tweak(s => Object.assign(s.timers, { inactivity: 60, warning: 30, reconnect: 45, pauseDelay: 2 }))))
	for (const seat of [0, 1]) applyMove(m.rules, seat, { type: 'accept', drawId: 1, actionId }, random)
	expect(matchView(m, 'g', 'r', 1, [], 0, 0)).toMatchObject({ warnAt: 30_000, inactiveAt: 60_000, config: { reconnectMs: 45_000 } })
	synchronize(m, 100, [true, false], [])
	expect(m.missing).toEqual([{ seat: 1, reason: 'offline', deadline: 45_100 }])
	expect(matchView(m, 'g', 'r', 1, [], 0, 100)).toMatchObject({ pause: { showAt: 2100 } })
})

test('the history says what each save changed', () => {
	const after = tweak((s) => {
		s.rounds.count = 4
		s.volume = 60
		s.cards[0]!.enabled = false
		s.cards.push({ low: 'Old', high: 'New', enabled: true })
	})
	expect(changesBetween(defaultSettings, after)).toEqual([
		{ path: 'rounds.count', from: '3', to: '4' },
		{ path: 'volume', from: '80', to: '60' },
		{ path: 'cards.on', from: '', to: 'Old–New' },
		{ path: 'cards.off', from: 'Cold–Hot', to: '' },
	])
	expect(changesBetween(defaultSettings, defaultSettings)).toEqual([])
})
