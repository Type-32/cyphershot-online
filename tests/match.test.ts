import { expect, test } from 'bun:test'
import { matchView, startMatch, submit, synchronize } from '../server/utils/game/match'

const random = () => 0
const actionId = crypto.randomUUID()
const all = [true, true, true, true]
const quit = { type: 'quit', confirm: true, actionId } as const
const accept = { type: 'accept', drawId: 1, actionId } as const
const vote = (pauseId: number, vote = true) => ({ type: 'abandon-vote', vote, pauseId, actionId } as const)

test('a refresh restores the exact attempt and freezes only outstanding timers', () => {
	const m = startMatch('classic', 0, random)
	for (let seat = 0; seat < 4; seat++) submit(m, seat, accept, 10, random)
	submit(m, 0, { type: 'clue', clue: 'Ice cube', actionId, round: 1 }, 100, random)
	expect(m.owedSince).toEqual([null, 100, 10, null])
	synchronize(m, 200, [false, true, true, true], [])
	// A paused view still lists what the player may do afterwards, so the client keeps their selection.
	expect(matchView(m, 'g', 'r', 1, [], 1, 200)).toMatchObject({ pause: { showAt: 5200 }, inactiveAt: null, board: { actions: ['guess', 'abandon-vote'] } })
	expect(matchView(m, 'g', 'r', 1, [], 0, 200)).toMatchObject({ board: { actions: ['return'] } })
	expect(() => submit(m, 1, { type: 'guess', point: { x: 0, y: 0 }, actionId, round: 1 }, 300, random)).toThrow('GAME_PAUSED')
	synchronize(m, 120199, all, [])
	expect(m.rules.lanes[0].clue).toBe('Ice cube')
	expect(m.owedSince).toEqual([null, 120099, 120009, null])
	expect(m.pausedAt).toBeNull()
})

test('waiting players never go AFK; an inactive seat must explicitly return', () => {
	const m = startMatch('classic', 0, random)
	for (let seat = 0; seat < 4; seat++) submit(m, seat, accept, 0, random)
	expect(matchView(m, 'g', 'r', 1, [], 0, 0)).toMatchObject({ warnAt: 90000, inactiveAt: 120000 })
	synchronize(m, 120000, all, [])
	expect(m.missing.map(a => a.seat)).toEqual([0, 2])
	synchronize(m, 120010, all, [])
	expect(() => submit(m, 2, vote(m.pauseId), 120011, random)).toThrow('INVALID_ROLE')
	for (const seat of [0, 2]) submit(m, seat, { type: 'return', pauseId: m.pauseId, actionId }, 120020, random)
	expect(m.owedSince).toEqual([120020, null, 120020, null])
	synchronize(m, 240020, all, [])
	synchronize(m, 360020, all, [])
	expect(m.end?.reason).toBe('inactivity_timeout')
})

test('vote withdrawal, voter changes and stale votes cannot silently end a game', () => {
	const m = startMatch('classic', 0, random)
	synchronize(m, 10, [true, true, true, false], [])
	submit(m, 0, vote(1), 11, random)
	submit(m, 0, vote(1, false), 12, random)
	expect(m.votes).toEqual([])
	submit(m, 0, vote(1), 13, random)
	submit(m, 1, vote(1), 14, random)
	expect(m.end).toBeNull()
	synchronize(m, 20, [true, true, false, false], [])
	expect(m.votes).toEqual([])
	expect(m.missing.map(p => p.deadline)).toEqual([120010, 120020])
	expect(() => submit(m, 1, vote(1), 21, random)).toThrow('STALE_ACTION')
	synchronize(m, 22, all, [])
	expect(() => submit(m, 1, vote(2), 23, random)).toThrow('STALE_ACTION')
	synchronize(m, 24, [false, false, false, false], [])
	expect(m.end).toBeNull()
	synchronize(m, 25, [true, false, false, false], [])
	submit(m, 0, vote(m.pauseId), 26, random)
	expect(m.end?.reason).toBe('unanimous_vote')
})

for (const at of [120000, 120001]) test(`return at ${at} cannot beat timeout`, () => {
	const m = startMatch('coop', 0, random)
	synchronize(m, 0, [false, false], [])
	synchronize(m, at, [true, true], [])
	expect(m.end?.reason).toBe('reconnect_timeout')
	expect(() => submit(m, 1, quit, at, random)).toThrow('GAME_ABANDONED')
	expect(synchronize(m, at, [true, true], [], true)).toBe(false)
	const view = matchView(m, 'g', 'r', 2, [], 1, at)
	expect(view).not.toHaveProperty('board')
})

test('a restart grants a fresh window; bans, quits and one-voter consent are terminal', () => {
	const m = startMatch('coop', 0, random)
	synchronize(m, 0, [true, false], [])
	synchronize(m, 150000, [false, false], [], true)
	expect(m.missing.map(p => p.deadline)).toEqual([270000, 270000])
	synchronize(m, 150001, [true, false], [])
	submit(m, 0, vote(m.pauseId), 150002, random)
	expect(m.end?.reason).toBe('unanimous_vote')
	for (const seat of [0, 1, 2, 3]) {
		const game = startMatch('classic', 0, random)
		submit(game, seat, quit, 1, random)
		expect(game.end).toEqual({ reason: 'player_quit', responsible: seat })
	}
	const banned = startMatch('coop', 0, random)
	synchronize(banned, 100, [true, true], [0])
	expect(banned.end).toEqual({ reason: 'player_banned', responsible: 0 })
})
