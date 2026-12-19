import { useMutation } from '@pinia/colada'
import { promiseTimeout } from '@vueuse/core'
import { z } from 'zod'
import { errorStatus, GameError, type ErrorCode } from '#shared/errors'
import type { RoomView } from '#shared/rooms'

export type Lock = 'session' | 'controller' | 'banned'
export const useLock = () => useState<Lock | null>('lock', () => null)
const useControllerId = () => useState<string | null>('controller', () => null)

const locks: Partial<Record<ErrorCode, Lock>> = {
	SESSION_EXPIRED: 'session', SESSION_REVOKED: 'session', CONTROLLER_REVOKED: 'controller', ACCOUNT_BANNED: 'banned',
}
const retryable: Partial<Record<ErrorCode, true>> = { SERVICE_UNAVAILABLE: true, REQUEST_TIMEOUT: true, INTERNAL_ERROR: true }
const errorBody = z.object({ data: z.object({ data: z.object({ code: z.enum(Object.keys(errorStatus) as [ErrorCode]) }) }) })

export function errorCode(error: unknown): ErrorCode {
	if (error instanceof GameError) return error.code
	// No recognisable response means the network or server is unreachable.
	return errorBody.safeParse(error).data?.data.data.code ?? 'SERVICE_UNAVAILABLE'
}

/**
 * Takes control of this account's seat from this tab (superseding any other tab or device) and returns
 * the current room, which is also cached, in one round trip.
 */
export async function takeControl() {
	const result = await $fetch<{ controllerId: string, room: RoomView | null }>('/api/v1/start', { method: 'POST' }).catch((error) => {
		const code = errorCode(error)
		const lock = locks[code]
		if (lock) useLock().value = lock
		throw new GameError(code)
	})
	useControllerId().value = result.controllerId
	useLock().value = null
	if (result.room) cacheRoom(result.room)
	return result
}

export function controllerId() {
	return useControllerId().value
}

/** Same-origin API call with the controller header, retried with the same body when the server was unreachable. */
export async function callApi<T>(path: string, options: { method?: 'GET' | 'POST', body?: object } = {}): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			const id = controllerId() ?? (await takeControl()).controllerId
			return await $fetch<T>(`/api/v1/${path}`, { ...options, retry: false, headers: { 'X-Controller-ID': id } })
		} catch (error) {
			const code = errorCode(error)
			const lock = locks[code]
			if (lock) useLock().value = lock
			if (!retryable[code] || attempt >= 2) throw new GameError(code)
			await promiseTimeout(800 * 2 ** attempt)
		}
	}
}

/**
 * One control's command: one actionId per submission, reused by `retry()`. `predict` may show the
 * likely result at once and returns its undo, run if the server refuses.
 */
export function useCommand<T>(path: MaybeRefOrGetter<string>, predict?: (body: object) => (() => void) | undefined) {
	const code = ref<ErrorCode | null>(null)
	let last: object | undefined
	const { mutateAsync, asyncStatus } = useMutation({
		mutation: (body: object) => callApi<T>(toValue(path), { method: 'POST', body }),
		onMutate: body => ({ undo: predict?.(body) }),
		onError: (_error, _body, context) => context.undo?.(),
	})
	const pending = computed(() => asyncStatus.value === 'loading')

	async function send(body: object): Promise<T | undefined> {
		if (pending.value) return
		code.value = null
		try {
			const result = await mutateAsync(body)
			last = undefined
			return result
		} catch (error) {
			code.value = errorCode(error)
			// Kept for a resend: the server may not have answered, or refused only because the match is paused.
			if (!retryable[code.value] && code.value !== 'GAME_PAUSED') last = undefined
		}
	}

	return {
		pending,
		code,
		/** True when the last failure may still have been applied: offer a manual retry with the same action. */
		canRetry: computed(() => !!code.value && !!retryable[code.value]),
		/** Refused only because the match is paused: `resendOnResume` sends it again once play continues. */
		held: computed(() => code.value === 'GAME_PAUSED'),
		run: (body: object = {}) => send(last = { ...body, actionId: crypto.randomUUID() }),
		retry: () => last ? send(last) : Promise.resolve(undefined),
	}
}
