import type { MatchView } from '#shared/rooms'

const clueMs = 800 // the board wakes up while the slip decrypts
const pauseMs = 600 // colour drains or returns
const calmMs = 300 // every beat collapses to a quick fade under calm

/** `impactMs`: the match's setting for a shell's or a bomb stick's delivery, then the mark. */
function duration(item: Beat, impactMs: number): number {
	switch (item.type) {
		case 'shotResolved':
			return impactMs
		case 'roundAdvanced':
		case 'flagReplaced':
			return beat.moment
		case 'clueArrived':
			return clueMs
		case 'paused':
		case 'resumed':
			return pauseMs
		case 'finished':
		case 'abandoned':
			return beat.long
		default:
			return beat.commit
	}
}

/**
 * Plays the beats between consecutive views one at a time. `presented` trails `latest` while beats play
 * and catches up at the end of each batch; it snaps when replay would be stale or too long.
 */
export function useDirector(latest: Ref<MatchView | null>, reconnects: Ref<number>) {
	const presented = shallowRef(latest.value)
	const current = shallowRef<Beat | null>(null)
	const queue = ref(0)
	const calm = useCalm()
	const visibility = useDocumentVisibility()
	const batches: { beats: Beat[], view: MatchView }[] = []
	let last = latest.value
	let token = 0
	let running = -1
	let timer: number | undefined
	let endBeat: (() => void) | undefined

	function skip() {
		clearTimeout(timer)
		endBeat?.()
	}

	function snap() {
		token++
		batches.length = 0
		queue.value = 0
		current.value = null
		presented.value = latest.value
		skip()
	}

	async function play() {
		if (running === token) return
		const run = running = token
		while (batches.length && run === token) {
			const batch = batches[0]!
			for (const item of batch.beats) {
				if (run !== token) break
				queue.value--
				current.value = item
				const { promise, resolve } = Promise.withResolvers<void>()
				endBeat = resolve
				const ms = duration(item, batch.view.config.feel.impactMs)
				timer = window.setTimeout(resolve, calm.value ? Math.min(calmMs, ms) : ms)
				await promise
			}
			if (run !== token) break
			batches.shift()
			presented.value = batch.view
		}
		if (run !== token) return
		current.value = null
		running = -1
	}

	watch(latest, (next) => {
		const prev = last
		last = next
		if (!next || !prev || !presented.value || next.id !== prev.id || visibility.value === 'hidden') return snap()
		const beats = diffViews(prev, next)
		// The beat about to start right away is not waiting.
		if (queue.value + beats.length - (current.value ? 0 : 1) > 3) return snap()
		batches.push({ beats, view: next })
		queue.value += beats.length
		void play()
	})
	watch(reconnects, snap)
	watch(visibility, value => value === 'hidden' && snap())
	onScopeDispose(() => {
		token++
		clearTimeout(timer)
	})

	return { presented, beat: current, queue, skip }
}
