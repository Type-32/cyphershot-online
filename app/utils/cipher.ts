// Presentation only: the clue travels to the server in plain text. This dresses its sending up as cipher traffic.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** The clue's letters as A–Z: accents dropped, letters of other scripts folded onto A–Z by code point. */
export function cipherLetters(text: string): string[] {
	return [...text.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()]
		.filter(char => /\p{L}/u.test(char))
		.map(char => alphabet.includes(char) ? char : alphabet[char.codePointAt(0)! % 26]!)
}

/** Enigma-flavoured: the rotor steps with every letter, and, like the real machine, no letter enciphers to itself. */
export function encipher(letter: string, position: number): string {
	const shift = (position * 7 + 11) % 25 + 1
	return alphabet[(alphabet.indexOf(letter) + shift) % 26]!
}

export const morse: Readonly<Record<string, string>> = {
	A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
	N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
}
