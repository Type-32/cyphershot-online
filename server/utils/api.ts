import { createError, defineHandler, getRequestIP, isNuxtError, type RequestEvent, useRuntimeConfig } from 'nuxt/server'
import type { db } from '../db/client'
import { ZodError } from 'zod'
import { errorStatus, GameError, type ErrorCode } from '../../shared/errors'

export type Db = typeof db
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export function checkOrigin(request: Pick<Request, 'url' | 'headers'>) {
	const url = useRuntimeConfig().public.siteUrl || request.url
	const expected = new URL(url.replace(/^ws/, 'http')).origin
	if (request.headers.get('origin') !== expected) throw new GameError('INVALID_ORIGIN')
}

const limits = new Map<string, { until: number, count: number }>()
let sweepAt = 0
export function rateLimit(event: RequestEvent, bucket: string, max: number) {
	const now = Date.now()
	if (now >= sweepAt) {
		for (const [key, value] of limits) if (value.until <= now) limits.delete(key)
		sweepAt = now + 60_000
	}
	const key = `${bucket}:${getRequestIP(event)}`
	let limit = limits.get(key)
	if (!limit || limit.until <= now) {
		limit = { until: now + 60_000, count: 0 }
		limits.set(key, limit)
	}
	if (++limit.count > max) {
		event.res.headers.set('Retry-After', String(Math.ceil((limit.until - now) / 1000)))
		throw new GameError('RATE_LIMITED')
	}
}

function errorCode(error: unknown): ErrorCode {
	if (error instanceof GameError) return error.code
	if (error instanceof ZodError) {
		const field = error.issues[0]?.path[0]
		return field === 'point' ? 'INVALID_COORDINATE' : field === 'clue' ? 'INVALID_CLUE' : 'INVALID_INPUT'
	}
	if (isNuxtError(error) && error.status < 500) {
		if (error.status === 401) return 'SESSION_EXPIRED'
		if (error.status === 403) return 'INVALID_ROLE'
		return 'INVALID_INPUT'
	}
	if (error instanceof Error) {
		const cause = error.cause ?? error
		if (cause instanceof Error && 'code' in cause) {
			const code = String(cause.code)
			if (/TIMEOUT|ETIMEDOUT|57014/.test(code)) return 'REQUEST_TIMEOUT'
			if (/^(08|53|57P0|40001|40P01|CONNECTION|E[A-Z])/.test(code)) return 'SERVICE_UNAVAILABLE'
		}
	}
	return 'INTERNAL_ERROR'
}

export function api<T>(handler: (event: RequestEvent) => Promise<T>) {
	return defineHandler(async event => {
		event.res.headers.set('Cache-Control', 'no-store')
		try {
			if (event.req.method !== 'GET') checkOrigin(event.req)
			return await handler(event)
		} catch (error) {
			const code = errorCode(error)
			const status = errorStatus[code]
			if (status >= 500) {
				const id = crypto.randomUUID()
				event.res.headers.set('X-Request-ID', id)
				console.error('API failure', id, event.req.method, code)
			}
			throw createError({ status, statusText: code, data: { code, retryable: status >= 503 || status === 429 } })
		}
	})
}
