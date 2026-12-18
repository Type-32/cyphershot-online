// Every spring and duration lives here; components never invent their own numbers.
export const spring = {
	snap: { type: 'spring', stiffness: 520, damping: 32 }, // hover, selection
	pop: { type: 'spring', stiffness: 420, damping: 16 }, // arrivals with overshoot
	slam: { type: 'spring', stiffness: 700, damping: 22, mass: 1.4 }, // stamps
	drift: { type: 'spring', stiffness: 120, damping: 20 }, // ambient, slow moves
} as const

/** Milliseconds. */
export const beat = {
	touch: 120,
	commit: 450,
	minFlight: 600,
	freeze: 80,
	moment: 1200,
	long: 1800,
	grace: 5000,
} as const
