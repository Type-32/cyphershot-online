import { z } from 'zod'

export type Mode = 'classic' | 'coop'

export function seatCount(mode: Mode): number {
	return mode === 'classic' ? 4 : 2
}

type Card = readonly [string, string]
const cards: Card[] = [
	['Cold', 'Hot'], ['Sticky', 'Slippery'], ['Soft', 'Hard'],
	['Sweet', 'Bitter'], ['Dry', 'Wet'], ['Dark', 'Bright'],
	['Light', 'Heavy'], ['Matte', 'Shiny'], ['Rough', 'Smooth'],
	['Quiet', 'Loud'], ['Calm', 'Chaotic'], ['Boring', 'Exciting'],
	['Playful', 'Serious'], ['Simple', 'Complex'], ['Cheap', 'Expensive'],
	['Common', 'Rare'], ['Natural', 'Artificial'], ['Safe', 'Dangerous']
]
for (const card of cards) Object.freeze(card)
export const deck = Object.freeze(cards)

/** Row letters, bottom up; a grid has as many as points per side (4–8, set per match). */
export const rowLetters = 'ABCDEFGH'
// Bounded by the largest grid; the rules check the match's own size.
const index = z.int().min(0).max(rowLetters.length - 1)
export const coords = z.strictObject({ x: index, y: index })
export type Point = z.infer<typeof coords>

export function coordinateLabel({ x, y }: Point): string {
	return `${rowLetters[y]}${x + 1}`
}

/** A lone row letter of this grid reads as a coordinate, so a clue may not be one. */
export function isRowLetter(word: string, size: number): boolean {
	const row = rowLetters.indexOf(word.toUpperCase())
	return word.length === 1 && row >= 0 && row < size
}

const actionId = z.uuid()
const drawId = z.int().positive()
// The dashboard allows up to 9 rounds plus a tiebreak.
const round = z.int().min(1).max(10)
export const gameCommand = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('redraw'), actionId, drawId }),
	z.strictObject({ type: z.literal('accept'), actionId, drawId }),
	z.strictObject({ type: z.literal('clue'), actionId, round, clue: z.string().max(256) }),
	z.strictObject({ type: z.literal('guess'), actionId, round, point: coords }),
	z.strictObject({ type: z.literal('flag'), actionId, round, point: coords })
])
export type GameCommand = z.infer<typeof gameCommand>

// Each lane follows one target: the attacking team (Red, Blue) or the Co-op clue giver.
export type Lane = 0 | 1

/** Per seat: the lane whose target it sees, gives clues for, and guesses. */
export const roles = {
	classic: [
		{ visible: 0, clue: 0, guess: null },
		{ visible: 1, clue: null, guess: 0 },
		{ visible: 1, clue: 1, guess: null },
		{ visible: 0, clue: null, guess: 1 }
	],
	coop: [
		{ visible: 0, clue: 0, guess: 1 },
		{ visible: 1, clue: 1, guess: 0 }
	]
} as const
export interface Shot {
	id: number
	lane: Lane
	round: number
	clue: string | null
	guess: Point
	hit: boolean
}

export interface PlayerGameView {
	mode: Mode
	phase: 'setup' | 'play' | 'replacement' | 'finished'
	axes: { x: Card, y: Card }
	drawId: number
	accepted: number[]
	round: number
	score: { red: number, blue: number } | { coop: number }
	outcome: 'red' | 'blue' | 'draw' | 'coop' | null
	actions: GameCommand['type'][]
	/** Lanes whose flag was hit and still awaits its owner's replacement. Public: everyone saw the hit. */
	replacing: Lane[]
	attempts: {
		id: number
		lane: Lane
		phase: 'clue' | 'locked' | 'aiming' | 'resolved'
		clue: string | null
		target: Point | null
		marks: { guess: Point, hit: boolean }[]
	}[]
	history: Shot[]
}
