import { useQuery, useQueryCache } from '@pinia/colada'
import type { ErrorCode } from '#shared/errors'
import type { MatchView, RoomView } from '#shared/rooms'
import type { InjectionKey } from 'vue'

type Notice = { type: 'room.updated' | 'game.updated' | 'presence', id: string, revision: number }
export type RoomContext = ReturnType<typeof createRoom>
const key: InjectionKey<RoomContext> = Symbol('room')

export const roomKey = (code: string) => ['room', code.toUpperCase()]

// Equal revisions are accepted: presence and server time change without a revision bump.
function newerMatch(held: MatchView | null, next: MatchView | null) {
	return !held || !next || held.id !== next.id || next.revision >= held.revision ? next : held
}

/** Combines a fresh room view with the cached one so that a late, older response never wins. */
function mergeRoom(held: RoomView | undefined, next: RoomView): RoomView {
	if (!held || held.id !== next.id) return next
	const room = next.revision >= held.revision ? next : held
	const other = room === next ? held : next
	return { ...room, match: other.match?.id === room.match?.id ? newerMatch(other.match, room.match) : room.match }
}

/** Stores a room view (from any command or read) in the shared cache. */
export function cacheRoom(next: RoomView) {
	useQueryCache().setQueryData<RoomView>(roomKey(next.code), held => mergeRoom(held, next))
}

function createRoom(code: MaybeRefOrGetter<string>) {
	const queryCache = useQueryCache()
	const lock = useLock()
	const wanted = computed(() => toValue(code).toUpperCase())
	const cacheKey = computed(() => roomKey(wanted.value))
	/** Code of a different room this player already sits in, when joining failed with ALREADY_IN_ROOM. */
	const elsewhere = ref<string | null>(null)
	/** Bumped after every reconnect so the director snaps instead of replaying. */
	const reconnects = ref(0)

	// First load: the cached room (seeded by /play or /start), else start-up, else join by code.
	async function enter() {
		const current = controllerId() ? await callApi<RoomView | null>('rooms/current') : (await takeControl()).room
		if (current?.code === wanted.value) return current
		elsewhere.value = current?.code ?? null
		return callApi<RoomView>('rooms/join', { method: 'POST', body: { code: wanted.value, actionId: crypto.randomUUID() } })
	}

	// Each visit enters once (the cache may be from an earlier visit); later reads go by room id.
	let entered = false
	const query = useQuery({
		key: () => cacheKey.value,
		query: async () => {
			const held = queryCache.getQueryData<RoomView>(cacheKey.value)
			const next = entered && held ? await callApi<RoomView>(`rooms/${held.id}`) : await enter()
			entered = true
			return mergeRoom(queryCache.getQueryData<RoomView>(cacheKey.value), next)
		},
		enabled: () => !lock.value,
		staleTime: 2_000,
	})

	const room = computed(() => query.data.value ?? null)
	const game = computed(() => room.value?.match ?? null)
	const failure = computed<ErrorCode | null>(() => query.error.value ? errorCode(query.error.value) : null)
	/** False while neither the socket nor polling reaches the server. */
	const reachable = computed(() => failure.value !== 'SERVICE_UNAVAILABLE' && failure.value !== 'REQUEST_TIMEOUT')
	const error = computed(() => reachable.value ? failure.value : null)
	watch(reachable, (now, before) => {
		if (now && !before) reconnects.value++
	})

	// Notice bursts collapse into one request in flight plus at most one follow-up.
	let again = false
	async function refresh() {
		if (lock.value) return
		if (query.asyncStatus.value === 'loading') {
			again = true
			return
		}
		do {
			again = false
			await query.refetch()
		} while (again)
	}

	function applyRoom(next: RoomView | null | undefined) {
		if (next) queryCache.setQueryData<RoomView>(cacheKey.value, held => mergeRoom(held, next))
	}

	function applyGame(next: MatchView | null | undefined) {
		const held = room.value
		if (next && held) queryCache.setQueryData(cacheKey.value, { ...held, match: newerMatch(held.match, next) })
	}

	/**
	 * Shows a command's likely outcome at once. Returns the undo for a refused command: it restores the
	 * previous view if nothing newer arrived meanwhile, then fetches the truth.
	 */
	function predict(update: (view: RoomView) => RoomView) {
		const before = room.value
		if (!before) return
		const guess = update(before)
		queryCache.setQueryData(cacheKey.value, guess)
		return () => {
			if (room.value === guess) queryCache.setQueryData(cacheKey.value, before)
			void refresh()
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
			// Covers anything missed while connecting; skipped when the data is seconds old.
			void query.refresh()
		},
		onMessage(_, event) {
			if (event.data === 'pong') return
			const notice: Notice = JSON.parse(event.data)
			const held = room.value
			const mine = notice.type === 'game.updated'
				? notice.id === held?.gameId && notice.revision > (held.match?.revision ?? 0)
				: notice.id === held?.id
			if (mine) void refresh()
		},
		onDisconnected(_, event) {
			if (event.code === 4001) lock.value = event.reason === 'SESSION_REVOKED' ? 'session' : 'controller'
		},
	})

	// Polling is the baseline for state and presence: several server instances answer for one room, and a
	// socket only hears about commands that its own instance ran. Socket notices just make it faster.
	const shared = usePublicSettings()
	useIntervalFn(() => void refresh(), () => room.value?.status === 'playing' ? shared.value.pollMatchMs : shared.value.pollLobbyMs)

	/** (Re)open the socket for the current controller, e.g. after "Play here". */
	async function connect() {
		await query.refresh()
		const id = controllerId()
		if (!id || lock.value) return
		protocols.splice(0, protocols.length, id)
		socket.open()
	}
	onMounted(connect)
	// "Play here" clears the lock: reattach this tab.
	watch(lock, (now, before) => {
		if (before && !now) void connect()
	})

	return {
		room, game, error, elsewhere, reachable, reconnects, refresh, applyRoom, applyGame, predict,
		enter: () => {
			entered = false
			return query.refetch()
		},
		live: socket.status,
	}
}

/** Owns the room page's server state; children read it with `useRoomContext()`. */
export function useRoom(code: MaybeRefOrGetter<string>) {
	const context = createRoom(code)
	provide(key, context)
	return context
}

/** Sends a command that was refused because the match was paused again, on the first view that is not paused. */
export function resendOnResume(game: Ref<MatchView | null>, command: { held: Ref<boolean> }, resend: () => void) {
	watch(game, (view) => {
		if (command.held.value && view && !('pause' in view && view.pause)) resend()
	})
}

export function useRoomContext() {
	const context = inject(key)
	if (!context) throw new Error('useRoomContext() outside a room page')
	return context
}
