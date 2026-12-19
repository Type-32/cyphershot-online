import { expect, test } from 'bun:test'
import { cipherLetters, encipher, morse } from '../app/utils/cipher'

test('any clue becomes A–Z letters that never encipher to themselves and all have Morse', () => {
	expect(cipherLetters('Crème brûlée!')).toEqual([...'CREMEBRULEE'])
	expect(cipherLetters('Жар-птица 2')).toHaveLength(8)
	for (let position = 0; position < 60; position++) {
		for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
			const cipher = encipher(letter, position)
			expect(cipher).not.toBe(letter)
			expect(morse[cipher]).toMatch(/^[.-]+$/)
		}
	}
})
