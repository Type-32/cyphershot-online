import { GameError } from '../../../shared/errors'
import { seatCount, type Mode } from '../../../shared/game'
import type { Absence, BoardView, EndReason, MatchCommand, MatchView, Player } from '../../../shared/rooms'
import { clientConfig, legacyConfig, type MatchConfig } from '../../../shared/settings'
import { actions, applyMove, configOf, createRules, project, type Rules } from './rules'

export type Match = {
	rules: Rules
	owedSince: (number | null)[]
	pausedAt: number | null
	pauseId: number
	missing: Absence[]
	votes: number[]
	end: { reason: EndReason, responsible: number | null } | null
	/** Telemetry clock: when the match started and how long it has been paused in total. Absent on older matches. */
	startedAt?: number
	pausedTotal?: number
}

export function startMatch(mode: Mode, now: number, random: (max: number) => number, config: MatchConfig = legacyConfig): Match {
	return {
		rules: createRules(mode, random, config), owedSince: Array(seatCount(mode)).fill(now),
		pausedAt: null, pauseId: 0, missing: [], votes: [], end: null, startedAt: now, pausedTotal: 0,
	}
}

function changeVoters(m: Match, now: number) {
	m.votes = []
	m.pauseId++
	if (m.missing.length) {
		m.pausedAt ??= now
	} else if (m.pausedAt !== null) {
		const elapsed = now - m.pausedAt
		m.owedSince = m.owedSince.map(t => t === null ? null : t + elapsed)
		m.pausedTotal = (m.pausedTotal ?? 0) + elapsed
		m.pausedAt = null
	}
}

// Settle deadlines before reattaching a seat, including at the exact deadline.
export function synchronize(m: Match, now: number, online: boolean[], banned: number[], recovery = false) {
	if (m.end || m.rules.outcome) return false
	if (banned.length) {
		m.end = { reason: 'player_banned', responsible: banned[0]! }
		return true
	}
	if (recovery) {
		m.missing = online.map((_, seat) => ({ seat, reason: 'offline', deadline: now + configOf(m.rules).reconnectMs }))
		changeVoters(m, now)
		return true
	}
	const expired = m.missing.find(p => p.deadline <= now)
	if (expired) {
		m.end = { reason: expired.reason === 'inactive' ? 'inactivity_timeout' : 'reconnect_timeout', responsible: expired.seat }
		return true
	}
	let changed = false
	for (const [seat, connected] of online.entries()) {
		const i = m.missing.findIndex(p => p.seat === seat)
		if (i !== -1) {
			if (connected && m.missing[i]!.reason === 'offline') {
				m.missing.splice(i, 1)
				changed = true
			}
			continue
		}
		const since = m.owedSince[seat]
		const { inactivityMs, reconnectMs } = configOf(m.rules)
		const inactive = m.pausedAt === null && since != null && now >= since + inactivityMs
		if (!connected || inactive) {
			m.missing.push({ seat, reason: connected ? 'inactive' : 'offline', deadline: now + reconnectMs })
			changed = true
		}
	}
	if (changed) changeVoters(m, now)
	return changed
}

export function submit(m: Match, seat: number, cmd: MatchCommand, now: number, random: (max: number) => number) {
	if (m.end) throw new GameError('GAME_ABANDONED')
	if (m.rules.outcome) throw new GameError('GAME_FINISHED')
	if (cmd.type === 'quit') {
		m.end = { reason: 'player_quit', responsible: seat }
		return
	}
	if ('pauseId' in cmd) {
		if (cmd.pauseId !== m.pauseId || m.pausedAt === null) throw new GameError('STALE_ACTION')
		const i = m.missing.findIndex(p => p.seat === seat)
		if (cmd.type === 'return') {
			if (m.missing[i]?.reason !== 'inactive') throw new GameError('INVALID_PHASE')
			m.missing.splice(i, 1)
			m.owedSince[seat] = m.pausedAt
			changeVoters(m, now)
			return
		}
		if (i !== -1) throw new GameError('INVALID_ROLE')
		m.votes = m.votes.filter(v => v !== seat)
		if (cmd.vote) m.votes.push(seat)
		if (m.votes.length && m.votes.length + m.missing.length === m.owedSince.length) {
			m.end = { reason: 'unanimous_vote', responsible: null }
		}
		return
	}
	if (m.pausedAt !== null) throw new GameError('GAME_PAUSED')
	const round = m.rules.round
	applyMove(m.rules, seat, cmd, random)
	m.owedSince = m.owedSince.map((since, i) => {
		if (!actions(m.rules, i).some(action => action !== 'redraw')) return null
		return i === seat || round !== m.rules.round ? now : since ?? now
	})
}

export function matchView(m: Match, id: string, roomId: string, revision: number, players: Player[], seat: number, serverTime: number): MatchView {
	const config = configOf(m.rules)
	const base = { id, roomId, revision, players, seat, serverTime, config: clientConfig(config) }
	if (m.end) return { ...base, status: 'abandoned', ...m.end }
	const board: BoardView = project(m.rules, seat)
	const pause = m.pausedAt === null ? null : {
		id: m.pauseId, showAt: m.pausedAt + config.pauseDelayMs, votes: m.votes, missing: m.missing,
	}
	// The real actions stay listed, so the client keeps what the player selected; it disables them while paused.
	if (pause) board.actions = [...board.actions, pause.missing.some(p => p.seat === seat) ? 'return' : 'abandon-vote']
	const since = pause ? null : m.owedSince[seat]
	return {
		...base, status: m.rules.outcome ? 'finished' : 'playing', board, pause,
		warnAt: since == null ? null : since + config.warningMs,
		inactiveAt: since == null ? null : since + config.inactivityMs,
	}
}
