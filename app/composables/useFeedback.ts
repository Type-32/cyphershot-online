// Sounds are synthesised with Web Audio, so there are no clips to license or preload.
type Voice = [wave: OscillatorType | 'noise', from: number, to: number, ms: number, gain: number, delay?: number]

const sounds = {
	tick: [['square', 1900, 1900, 14, 0.03]],
	press: [['triangle', 340, 210, 45, 0.08]],
	key: [['noise', 3200, 2400, 22, 0.18]],
	slide: [['noise', 900, 2600, 180, 0.12]],
	stamp: [['noise', 180, 90, 90, 0.5], ['sine', 120, 60, 120, 0.35]],
	lock: [['square', 1200, 1200, 30, 0.05], ['square', 1600, 1600, 30, 0.05, 50]],
	shot: [['noise', 2000, 400, 140, 0.3], ['sawtooth', 600, 120, 140, 0.06]],
	hit: [['sine', 90, 40, 300, 0.5], ['noise', 600, 200, 260, 0.35, 20], ['triangle', 880, 880, 160, 0.06, 140]],
	miss: [['sine', 160, 90, 160, 0.3]],
	round: [['triangle', 520, 520, 90, 0.07], ['triangle', 780, 780, 140, 0.07, 100]],
	win: [['triangle', 523, 523, 140, 0.08], ['triangle', 659, 659, 140, 0.08, 130], ['triangle', 784, 784, 320, 0.09, 260]],
	alert: [['square', 440, 440, 120, 0.05], ['square', 330, 330, 180, 0.05, 160]],
} satisfies Record<string, Voice[]>

const vibrations: Partial<Record<Sound, number[]>> = {
	press: [8], stamp: [30], lock: [15], shot: [20], hit: [40, 40, 90], miss: [25], alert: [60, 50, 60], win: [30, 40, 30, 40, 120],
}

export type Sound = keyof typeof sounds

let context: AudioContext | undefined
let noise: AudioBuffer | undefined

function play(voices: Voice[]) {
	context ??= new AudioContext()
	if (context.state === 'suspended') void context.resume()
	const now = context.currentTime
	for (const [wave, from, to, ms, gain, delay = 0] of voices) {
		const start = now + delay / 1000
		const end = start + ms / 1000
		const amp = context.createGain()
		amp.gain.setValueAtTime(gain, start)
		amp.gain.exponentialRampToValueAtTime(0.0001, end)
		amp.connect(context.destination)
		if (wave === 'noise') {
			if (!noise) {
				noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
				noise.getChannelData(0).forEach((_, i, data) => data[i] = Math.random() * 2 - 1)
			}
			const source = context.createBufferSource()
			const filter = context.createBiquadFilter()
			source.buffer = noise
			filter.type = 'bandpass'
			filter.frequency.setValueAtTime(from, start)
			filter.frequency.exponentialRampToValueAtTime(to, end)
			source.connect(filter).connect(amp)
			source.start(start)
			source.stop(end)
		} else {
			const osc = context.createOscillator()
			osc.type = wave
			osc.frequency.setValueAtTime(from, start)
			osc.frequency.exponentialRampToValueAtTime(to, end)
			osc.connect(amp)
			osc.start(start)
			osc.stop(end)
		}
	}
}

export function useFeedbackSettings() {
	return useLocalStorage('cyphershot:feedback', { sound: true, vibration: true, reduce: false }, { mergeDefaults: true })
}

/** True when the system asks for reduced motion or the player turned on "Reduce effects". */
export function useCalm() {
	const settings = useFeedbackSettings()
	const system = usePreferredReducedMotion()
	return computed(() => settings.value.reduce || system.value === 'reduce')
}

/** One call per named event: plays its sound and vibration. Always paired with a visual response. */
export function useFeedback() {
	const settings = useFeedbackSettings()
	const { vibrate, isSupported } = useVibrate()
	return (name: Sound) => {
		if (import.meta.server) return
		if (settings.value.sound) play(sounds[name])
		const pattern = vibrations[name]
		if (pattern && settings.value.vibration && isSupported.value) vibrate(pattern)
	}
}

// Browsers keep audio suspended until a gesture; unlock it on the first press anywhere.
if (import.meta.client) {
	addEventListener('pointerdown', () => {
		context ??= new AudioContext()
		void context.resume()
	}, { once: true, capture: true })
}
