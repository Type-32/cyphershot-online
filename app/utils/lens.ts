/**
 * The Agent's scope lens, shared by the shader (which bends the photograph) and the board (which places
 * dots, craters and notes), so what is drawn and what is clickable line up. Barrel distortion: the world
 * at distance r from the centre shows at distance s, where s + k·s³ = r.
 *
 * Coordinates are field fractions, 0–1 from the field's top left. The lens works in the board's square,
 * where the field spans 14–94 % across and 6–86 % down, centred at (0.54, 0.46).
 */
export const lensStrength = { gun: 0.16, bomber: 0.07 } as const

const center = [0.54, 0.46] as const
const toSquare = (fx: number, fy: number) => [0.14 + 0.8 * fx - center[0], 0.06 + 0.8 * fy - center[1]] as const
const toField = (dx: number, dy: number) => [(dx + center[0] - 0.14) / 0.8, (dy + center[1] - 0.06) / 0.8] as const

/** Where a point of the world shows through the lens. */
export function lensed(fx: number, fy: number, k: number): readonly [number, number] {
	const [dx, dy] = toSquare(fx, fy)
	const r = Math.hypot(dx, dy)
	if (!k || !r) return [fx, fy]
	let s = r
	for (let i = 0; i < 4; i++) s -= (s + k * s ** 3 - r) / (1 + 3 * k * s * s)
	return toField(dx * s / r, dy * s / r)
}

/** The point of the world seen at a spot on the lens: the shader's own mapping. */
export function unlensed(fx: number, fy: number, k: number): readonly [number, number] {
	const [dx, dy] = toSquare(fx, fy)
	const scale = 1 + k * (dx * dx + dy * dy)
	return toField(dx * scale, dy * scale)
}
