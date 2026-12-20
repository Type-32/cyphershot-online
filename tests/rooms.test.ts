import { afterAll, beforeAll, expect, test } from 'bun:test'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { eq } from 'drizzle-orm'
import * as schema from '../server/db/schema'
import { dispatch, lockRoom, peek, type PlayRequest } from '../server/utils/game/store'
import type { MatchView, RoomView } from '../shared/rooms'
import { defaultSettings } from '../shared/settings'

const pg = new PGlite()
const db = drizzle(pg, { schema })
const uuid = () => crypto.randomUUID()
const ids = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']
const withoutTime = (view: unknown) => JSON.parse(JSON.stringify(view, (key, value) => key === 'serverTime' ? undefined : value))

beforeAll(async () => {
	const migrations = new URL('../server/db/migrations/postgresql/', import.meta.url)
	const journal = await Bun.file(new URL('meta/_journal.json', migrations)).json()
	for (const { tag } of journal.entries) await pg.exec(await Bun.file(new URL(`${tag}.sql`, migrations)).text())
	await db.insert(schema.user).values(ids.map(id => ({ id, username: id })))
	await db.insert(schema.activeSession).values(ids.map(userId => ({ userId, id: uuid(), seenAt: new Date(), expiresAt: new Date(Date.now() + 60000) })))
}, 15000)
afterAll(() => pg.close())

function send(actor: string, req: PlayRequest) {
	return db.transaction(tx => dispatch(tx, actor, req, []))
}

test('join capacity, idempotency, host transfer, and rematch use the migrated constraints', async () => {
	const create = { resource: 'rooms', command: { type: 'create', mode: 'coop', actionId: uuid() } } as const
	const room = await send('one', create) as RoomView
	const id = room.id
	expect((await send('one', create))?.id).toBe(id)
	const lobby = (actor: string, type: 'leave' | 'start' | 'rematch') => send(actor, { resource: 'rooms', id, command: { type, actionId: uuid() } })
	const ready = (actor: string) => send(actor, { resource: 'rooms', id, command: { type: 'ready', ready: true, actionId: uuid() } })
	const join = (actor: string) => send(actor, { resource: 'rooms', command: { type: 'join', code: room.code, actionId: uuid() } })
	await ready('one')
	const moved = await send('one', { resource: 'rooms', id, command: { type: 'seat', seat: 'random', actionId: uuid() } }) as RoomView
	expect(moved.members[0]).toMatchObject({ seat: 1, ready: false })
	await join('two')
	expect((await join('two') as RoomView).members).toHaveLength(2)
	await expect(join('three')).rejects.toThrow('ROOM_FULL')
	await expect(lobby('two', 'start')).rejects.toThrow('NOT_HOST')
	await expect(lobby('one', 'start')).rejects.toThrow('PLAYERS_NOT_READY')
	await ready('one')
	await ready('two')
	const playing = await lobby('one', 'start') as RoomView
	const gameId = playing.gameId!
	await expect(lobby('one', 'leave')).rejects.toThrow('GAME_IN_PROGRESS')
	await expect(send('three', { resource: 'games', id: gameId })).rejects.toThrow('GAME_NOT_FOUND')
	const move = { resource: 'games', id: gameId, command: { type: 'accept', drawId: 1, actionId: uuid() } } as const
	await send('one', move)
	await send('two', move)
	const replay = await send('one', move) as MatchView
	expect(replay).toMatchObject({ revision: 3, board: { phase: 'play', attempts: [{ target: null }, { target: expect.any(Object) }] } })
	await expect(send('one', { ...move, command: { ...move.command, type: 'redraw' } })).rejects.toThrow('STALE_ACTION')
	const quit = { resource: 'games', id: gameId, command: { type: 'quit', confirm: true, actionId: uuid() } } as const
	await send('one', quit)
	expect(await send('one', quit)).toMatchObject({ status: 'abandoned', reason: 'player_quit', responsible: 1 })
	// The timeline has each move once: retries and refused commands add nothing.
	const timeline = await db.select().from(schema.gameEvent).where(eq(schema.gameEvent.gameId, gameId)).orderBy(schema.gameEvent.revision, schema.gameEvent.index)
	expect(timeline.map(e => [e.revision, e.type, e.seat])).toEqual([[1, 'started', 1], [2, 'accepted', 1], [3, 'accepted', 0], [3, 'round', null], [4, 'abandoned', 1]])
	expect(timeline.at(-1)).toMatchObject({ data: { reason: 'player_quit' }, active: expect.any(Number) })
	expect(await send('two', { resource: 'rooms' })).toMatchObject({ hostId: 'two', status: 'lobby', members: [{ ready: false }] })
	await join('three')
	await ready('two')
	await ready('three')
	const next = await lobby('two', 'rematch') as RoomView
	expect(next.gameId).not.toBe(gameId)
	await expect(send('three', { resource: 'games', id: gameId })).rejects.toThrow('GAME_NOT_FOUND')
	await db.update(schema.user).set({ banned: true }).where(eq(schema.user.id, 'two'))
	await db.transaction(tx => lockRoom(tx, id, []))
	expect(await send('three', { resource: 'rooms' })).toMatchObject({ status: 'lobby', hostId: 'three' })
	expect(await send('three', { resource: 'games', id: next.gameId! })).toMatchObject({ status: 'abandoned', reason: 'player_banned' })
})

test('a match records the settings version it started on and keeps those settings to its end', async () => {
	const [host, guest] = ['seven', 'eight']
	const v7 = { version: 7, values: { ...defaultSettings, rounds: { count: 2, tiebreak: false } } }
	const create = { resource: 'rooms', command: { type: 'create', mode: 'coop', actionId: uuid() } } as const
	const lobby = await db.transaction(tx => dispatch(tx, host, create, [], v7)) as RoomView
	await send(guest, { resource: 'rooms', command: { type: 'join', code: lobby.code, actionId: uuid() } })
	for (const actor of [host, guest]) await send(actor, { resource: 'rooms', id: lobby.id, command: { type: 'ready', ready: true, actionId: uuid() } })
	const started = await db.transaction(tx => dispatch(tx, host, { resource: 'rooms', id: lobby.id, command: { type: 'start', actionId: uuid() } }, [], v7)) as RoomView
	const [row] = await db.select().from(schema.game).where(eq(schema.game.id, started.gameId!))
	expect(row).toMatchObject({ settingsVersion: 7, state: { rules: { config: { version: 7, rounds: 2, tiebreak: false } } } })
	// A newer version in force for later requests does not change the running match.
	const v8 = { version: 8, values: { ...defaultSettings, rounds: { count: 5, tiebreak: true } } }
	const view = await db.transaction(tx => dispatch(tx, guest, { resource: 'games', id: started.gameId! }, [], v8)) as MatchView
	expect(view.config.rounds).toBe(2)
	await send(host, { resource: 'games', id: started.gameId!, command: { type: 'quit', confirm: true, actionId: uuid() } })
})

test('an interrupted transaction cannot leave a membership or a receipt behind', async () => {
	const create = { resource: 'rooms', command: { type: 'create', mode: 'classic', actionId: uuid() } } as const
	expect(await peek(db, 'four', { resource: 'rooms' })).toBeNull()
	await expect(db.transaction(async tx => {
		await dispatch(tx, 'four', create, [])
		throw new Error('interrupt')
	})).rejects.toThrow('interrupt')
	expect(await send('four', { resource: 'rooms' })).toBeNull()
	expect(await send('four', create)).toMatchObject({ status: 'lobby', members: [{ userId: 'four' }] })
})

test('lock-free reads match the locked path and defer to it when something is due', async () => {
	const create = { resource: 'rooms', command: { type: 'create', mode: 'coop', actionId: uuid() } } as const
	const lobby = await send('five', create) as RoomView
	await send('six', { resource: 'rooms', command: { type: 'join', code: lobby.code, actionId: uuid() } })
	for (const actor of ['five', 'six']) await send(actor, { resource: 'rooms', id: lobby.id, command: { type: 'ready', ready: true, actionId: uuid() } })
	const started = await send('five', { resource: 'rooms', id: lobby.id, command: { type: 'start', actionId: uuid() } }) as RoomView
	expect(started.match).toMatchObject({ status: 'playing', seat: 0, board: { phase: 'setup' } })
	const read = { resource: 'rooms', id: lobby.id } as const
	expect(withoutTime(await peek(db, 'six', read))).toEqual(withoutTime(await send('six', read)))
	expect(withoutTime(await peek(db, 'six', { resource: 'rooms' }))).toEqual(withoutTime(await send('six', read)))
	await expect(peek(db, 'one', read)).rejects.toThrow('NOT_ROOM_MEMBER')
	// A player dropping out changes the match: the read hands over to the locked path, which pauses it.
	await db.update(schema.activeSession).set({ seenAt: null }).where(eq(schema.activeSession.userId, 'six'))
	// The player asking counts as present even before their own heartbeat lands.
	expect(await peek(db, 'six', read)).toMatchObject({ members: [{ online: true }, { online: true }] })
	expect(await peek(db, 'five', read)).toBeUndefined()
	expect(await send('five', { resource: 'games', id: started.gameId! })).toMatchObject({ pause: { missing: [{ seat: 1, reason: 'offline' }] } })
	expect(await peek(db, 'five', { resource: 'games', id: started.gameId! })).toMatchObject({ pause: { missing: [{ seat: 1 }] } })
})
