import type { ErrorCode } from '#shared/errors'
import type { MatchView, RoomView } from '#shared/rooms'
import type { InjectionKey } from 'vue'

type Notice = { type: 'room.updated' | 'game.updated' | 'presence', id: string, revision: number }
export type RoomContext = ReturnType<typeof createRoom>
const key: InjectionKey<RoomContext> = Symbol('room')

// Equal revisions are accepted: presence and server time change without a revision bump.
function newer<T extends { id: string, revision: number }>(held: T | null, next: T) {
	return !held || held.id !== next.id || next.revision >= held.revision
}

function createRoom(code: MaybeRefOrGetter<string>) {
	const room = shallowRef<RoomView | null>(null)
	const game = shallowRef<MatchView | null>(null)
	const error = ref<ErrorCode | null>(null)
	/** Code of a different room this player already sits in, when joining failed with ALREADY_IN_ROOM. */
	const elsewhere = ref<string | null>(null)
	/** False while neither the socket nor polling reaches the server. */
	const reachable = ref(true)
	/** Bumped after every reconnect so the director snaps instead of replaying. */
	const reconnects = ref(0)
	const lock = useLock()

	function applyGame(next: MatchView | null | undefined) {
		if (next && newer(game.value, next)) game.value = next
	}

	async function refreshGame(id = room.value?.gameId) {
		if (!id) return
		try {
			applyGame(await callApi<MatchView>(`games/${id}`))
		} catch (e) {
			if (errorCode(e) === 'SERVICE_UNAVAILABLE') reachable.value = false
		}
	}

	function applyRoom(next: RoomView | null | undefined) {
		if (!next || !newer(room.value, next)) return
		const gameChanged = next.gameId !== room.value?.gameId
		room.value = next
		error.value = null
		if (next.gameId && (gameChanged || next.status === 'playing')) void refreshGame(next.gameId)
	}

	async function refreshRoom() {
		const id = room.value?.id
		if (!id || lock.value) return
		try {
			applyRoom(await callApi<RoomView>(`rooms/${id}`))
			if (!reachable.value) reconnects.value++
			reachable.value = true
		} catch (e) {
			const failed = errorCode(e)
			if (failed === 'SERVICE_UNAVAILABLE' || failed === 'REQUEST_TIMEOUT') reachable.value = false
			else error.value = failed
		}
	}

	async function enter() {
		error.value = null
		elsewhere.value = null
		const wanted = toValue(code).toUpperCase()
		try {
			const current = await callApi<RoomView | null>('rooms/current')
			if (current?.code === wanted) return applyRoom(current)
			applyRoom(await callApi<RoomView>('rooms/join', { method: 'POST', body: { code: wanted, actionId: crypto.randomUUID() } }))
		} catch (e) {
			error.value = errorCode(e)
			if (error.value === 'ALREADY_IN_ROOM') elsewhere.value = (await callApi<RoomView | null>('rooms/current').catch(() => null))?.code ?? null
		}
	}

	// useWebSocket reads this same array on every (re)open; it carries the controller id.
	const protocols: string[] = []
	const socket = useWebSocket(() => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`, {
		immediate: false,
		protocols,
		heartbeat: { message: 'ping', responseMessage: 'pong', interval: 5000, pongTimeout: 4000 },
		autoReconnect: { retries: () => !lock.value, delay: retries => Math.min(1000 * 2 ** retries, 15000) },
		onConnected() {
			reconnects.value++
			reachable.value = true
			void refreshRoom()
		},
		onMessage(_, event) {
			if (event.data === 'pong') return
			const notice: Notice = JSON.parse(event.data)
			if (notice.type === 'game.updated') {
				if (notice.id === game.value?.id && notice.revision > game.value.revision) void refreshGame(notice.id)
			} else if (notice.id === room.value?.id) void refreshRoom()
		},
		onDisconnected(_, event) {
			if (event.code === 4001) lock.value = event.reason === 'SESSION_REVOKED' ? 'session' : 'controller'
		},
	})

	// Polling keeps presence and state alive whenever the socket is down.
	useIntervalFn(() => {
		if (socket.status.value !== 'OPEN') void refreshRoom()
	}, 5000)

	/** (Re)open the socket for the current controller, e.g. after "Play here". */
	function connect() {
		const id = controllerId()
		if (!id || lock.value) return
		protocols.splice(0, protocols.length, id)
		socket.open()
	}

	async function start() {
		await enter()
		connect()
	}
	onMounted(start)
	// "Play here" clears the lock: reattach this tab.
	watch(lock, (now, before) => {
		if (before && !now) void start()
	})

	return { room, game, error, elsewhere, reachable, reconnects, enter: start, refreshRoom, refreshGame, applyRoom, applyGame, live: socket.status }
}

/** Owns the room page's server state; children read it with `useRoomContext()`. */
export function useRoom(code: MaybeRefOrGetter<string>) {
	const context = createRoom(code)
	provide(key, context)
	return context
}

export function useRoomContext() {
	const context = inject(key)
	if (!context) throw new Error('useRoomContext() outside a room page')
	return context
}
