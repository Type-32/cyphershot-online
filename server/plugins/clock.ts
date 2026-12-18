import { definePlugin } from 'nitro'
import { tick } from '../utils/game/clock'

export default definePlugin(app => {
	if (import.meta.prerender) return
	let running = false
	const run = async () => {
		if (running) return
		running = true
		try { await tick() } finally { running = false }
	}
	void run()
	const timer = setInterval(run, 2000)
	app.hooks.hook('close', () => clearInterval(timer))
})
