import { roles, type Lane, type Mode } from '#shared/game'

export type Team = 'red' | 'blue' | 'coop'

/** Team colour of a seat: Classic seats 0–1 are Red, 2–3 Blue; Co-op shares one colour. */
export function seatTeam(mode: Mode, seat: number): Team {
	return mode === 'coop' ? 'coop' : seat < 2 ? 'red' : 'blue'
}

/** Team that owns (defends) the flag of a lane. Classic lane 0 is Red's attack on Blue's flag. */
export function flagTeam(mode: Mode, lane: Lane): Team {
	return mode === 'coop' ? 'coop' : lane === 0 ? 'blue' : 'red'
}

export type Tool = 'gun' | 'bomber'

/**
 * The weapon an Agent fires on `lane`, chosen per match from its id. The two lanes always get different
 * ones, and every client agrees without asking the server.
 */
export function agentTool(matchId: string, lane: Lane): Tool {
	return (Number.parseInt(matchId.slice(0, 2), 16) + lane) % 2 ? 'bomber' : 'gun'
}

export function seatRole(mode: Mode, seat: number) {
	return roles[mode][seat]!
}
