// Most sounds are synthesised with Web Audio. Recorded ones (`samples`) load after the first press and
// fall back to a synthesised stand-in until they arrive or if they fail.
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
	draw: [['triangle', 440, 440, 140, 0.08], ['triangle', 440, 440, 280, 0.08, 160]],
	lose: [['triangle', 392, 392, 180, 0.08], ['triangle', 330, 330, 180, 0.08, 170], ['triangle', 262, 247, 460, 0.09, 340]],
	alert: [['square', 440, 440, 120, 0.05], ['square', 330, 330, 180, 0.05, 160]],
} satisfies Record<string, Voice[]>

/** Recorded sounds, CC0; sources in public/media/CREDITS.md. `slots`: a sprite of equal one-shots, one picked at random. */
const samples = {
	type: { src: '/media/sfx/typewriter-keys.mp3', slots: 6, stand: 'key' },
	bell: { src: '/media/sfx/typewriter-bell.mp3', stand: 'round' },
	carriage: { src: '/media/sfx/typewriter-return.mp3', stand: 'slide' },
	tear: { src: '/media/sfx/paper-tear.mp3', stand: 'slide' },
	cannon: { src: '/media/sfx/cannon-fire.mp3', stand: 'shot' },
	impact: { src: '/media/sfx/shell-impact.mp3', stand: 'hit' },
	bombs: { src: '/media/sfx/bomb-impacts.mp3', slots: 2, stand: 'hit' },
	teletype: { src: '/media/sfx/teletype.mp3', stand: 'key' },
} satisfies Record<string, { src: string, slots?: number, stand: keyof typeof sounds }>

const vibrations: Partial<Record<Sound, number[]>> = {
	press: [8], stamp: [30], lock: [15], shot: [20], hit: [40, 40, 90], miss: [25], alert: [60, 50, 60], win: [30, 40, 30, 40, 120], draw: [40], lose: [120],
	cannon: [120], impact: [60], bombs: [30, 30, 30],
}

export type Sound = keyof typeof sounds | keyof typeof samples

let context: AudioContext | undefined
let noise: AudioBuffer | undefined
let master: GainNode | undefined
const buffers = new Map<string, AudioBuffer>()

/** Every sound goes through one gain, set to the player's volume (0–1) as it plays. */
function output(volume: number) {
	const ctx = audio()
	if (!master) {
		master = ctx.createGain()
		master.connect(ctx.destination)
	}
	master.gain.value = volume
	return master
}

function audio() {
	if (!context) {
		const ctx = context = new AudioContext()
		for (const [name, { src }] of Object.entries(samples)) {
			fetch(src).then(response => response.arrayBuffer()).then(data => ctx.decodeAudioData(data)).then(buffer => buffers.set(name, buffer), () => {})
		}
	}
	if (context.state === 'suspended') void context.resume()
	return context
}

function playSample(name: keyof typeof samples, volume: number) {
	const sample: { slots?: number, stand: keyof typeof sounds } = samples[name]
	const buffer = buffers.get(name)
	if (!buffer) return play(sounds[sample.stand], volume)
	const source = audio().createBufferSource()
	source.buffer = buffer
	source.connect(output(volume))
	if (!sample.slots) return source.start()
	const slot = buffer.duration / sample.slots
	source.start(0, Math.floor(Math.random() * sample.slots) * slot, slot)
}

function play(voices: Voice[], volume: number) {
	context = audio()
	const out = output(volume)
	const now = context.currentTime
	for (const [wave, from, to, ms, gain, delay = 0] of voices) {
		const start = now + delay / 1000
		const end = start + ms / 1000
		const amp = context.createGain()
		amp.gain.setValueAtTime(gain, start)
		amp.gain.exponentialRampToValueAtTime(0.0001, end)
		amp.connect(out)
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
	// `volume`: the player's own choice in %, or null for the dashboard's default.
	return useLocalStorage('cyphershot:feedback', { sound: true, vibration: true, reduce: false, volume: null as number | null }, { mergeDefaults: true })
}

/** The volume to play at, 0–1: the player's own, else the dashboard's default. */
export function useVolume() {
	const settings = useFeedbackSettings()
	const shared = usePublicSettings()
	return computed(() => (settings.value.volume ?? shared.value.volume) / 100)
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
	const volume = useVolume()
	const { vibrate, isSupported } = useVibrate()
	return (name: Sound) => {
		if (import.meta.server) return
		if (settings.value.sound) {
			if (name in samples) playSample(name as keyof typeof samples, volume.value)
			else play(sounds[name as keyof typeof sounds], volume.value)
		}
		const pattern = vibrations[name]
		if (pattern && settings.value.vibration && isSupported.value) vibrate(pattern)
	}
}

/**
 * A steady tone held for `ms`, with 5 ms ramps so it does not click: a telegraph key at 640 Hz, or,
 * gliding from `from` down to `to`, a falling bomb's whistle.
 */
export function useTone() {
	const settings = useFeedbackSettings()
	const volume = useVolume()
	return (ms: number, from = 640, to = from, gain = 0.09) => {
		if (import.meta.server || !settings.value.sound) return
		const ctx = audio()
		const start = ctx.currentTime
		const end = start + Math.max(ms, 15) / 1000
		const amp = ctx.createGain()
		amp.gain.setValueAtTime(0, start)
		amp.gain.linearRampToValueAtTime(gain, start + 0.005)
		amp.gain.setValueAtTime(gain, end - 0.005)
		amp.gain.linearRampToValueAtTime(0, end)
		const osc = ctx.createOscillator()
		osc.frequency.setValueAtTime(from, start)
		osc.frequency.exponentialRampToValueAtTime(to, end)
		osc.connect(amp).connect(output(volume.value))
		osc.start(start)
		osc.stop(end)
	}
}

// Browsers keep audio suspended until a gesture; unlock it (and fetch the recordings) on the first press anywhere.
if (import.meta.client) {
	addEventListener('pointerdown', () => void audio(), { once: true, capture: true })
}
