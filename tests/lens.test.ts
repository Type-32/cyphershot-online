import { expect, test } from 'bun:test'
import { lensed, lensStrength, unlensed } from '../app/utils/lens'

test('a point seen through the lens maps back to the grid point it shows, and edges bend inward', () => {
	for (const k of Object.values(lensStrength)) {
		for (let x = 0; x <= 5; x++) {
			for (let y = 0; y <= 5; y++) {
				const [sx, sy] = lensed(x / 5, y / 5, k)
				const [wx, wy] = unlensed(sx, sy, k)
				expect(wx).toBeCloseTo(x / 5, 6)
				expect(wy).toBeCloseTo(y / 5, 6)
			}
		}
		// Barrel distortion: a corner shows closer to the centre; the centre does not move.
		expect(lensed(0, 0, k)[0]).toBeGreaterThan(0)
		expect(lensed(0.5, 0.5, k)).toEqual([0.5, 0.5])
	}
})
