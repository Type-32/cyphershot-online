<script setup lang="ts">
import type { MatchDetail } from '#shared/admin'
import { coordinateLabel, type Point } from '#shared/game'
import { ratings } from '#shared/feedback'

definePageMeta({ layout: 'admin', middleware: ['admin'] })
const { t } = useI18n()
const f = useFormat()
const toast = useToast()
const route = useRoute()
const { user } = useAuthSession()
const isAdmin = computed(() => user.value?.role === 'admin')
const { data, error } = await useFetch<MatchDetail>(() => `/api/v1/admin/matches/${route.params.id}`)
if (error.value) throw createError({ status: 404, statusText: 'Match not found', fatal: true })
useHead({ title: () => t('admin.replay.title') })

const match = computed(() => data.value!.match)
const name = (seat: number | null) => seat === null ? '' : data.value?.players.find(p => p.seat === seat)?.username ?? t(`seats.${match.value.mode}.${seat}`)
const card = (axes: { x: string[], y: string[] }) => `${axes.x.join('–')} × ${axes.y.join('–')}`

type Line = { key: string, active: number | null, text: string, took?: number | null, grid?: { target: Point | null, guess: Point, hit: boolean }, color: 'neutral' | 'success' | 'error' | 'warning' | 'info' }
type Section = { key: string, title: string, lines: Line[] }

/** The timeline as sections (setup, each round, the end), one sentence per event, with how long each step took. */
const sections = computed<Section[]>(() => {
	const all: Section[] = [{ key: 'setup', title: t('admin.replay.setup'), lines: [] }]
	let roundAt: number | null = null
	let clueAt: (number | null)[] = [null, null]
	for (const e of data.value?.events ?? []) {
		const d = e.data as Record<string, any>
		const who = name(e.seat)
		const line: Line = { key: `${e.revision}-${e.index}`, active: e.active, text: '', color: 'neutral' }
		const since = (from: number | null) => e.active != null && from != null ? e.active - from : null
		switch (e.type) {
			case 'round':
				all.push({ key: `round-${d.round}`, title: d.round > 3 ? t('game.round.tiebreak') : t('game.paper.round', { round: d.round }), lines: [] })
				roundAt = e.active
				clueAt = [null, null]
				line.text = t('admin.replay.events.round', { flags: (d.targets as (Point | null)[]).map(p => p ? coordinateLabel(p) : '—').join(', ') })
				break
			case 'started': line.text = t('admin.replay.events.started', { cards: card(d.axes) }); break
			case 'redrawn': line.text = t('admin.replay.events.redrawn', { name: who, cards: card(d.axes) }); break
			case 'accepted': line.text = t('admin.replay.events.accepted', { name: who }); break
			case 'clue':
				clueAt[d.lane] = e.active
				line.text = t('admin.replay.events.clue', { name: who, clue: d.clue, count: d.words }, d.words)
				line.took = since(roundAt)
				break
			case 'fired': {
				// A clue can be read once sent (Classic) or once both are sent (Co-op).
				const readable = match.value.mode === 'classic' ? clueAt[d.lane] ?? null : clueAt.every(at => at != null) ? Math.max(...clueAt as number[]) : null
				line.text = t('admin.replay.events.fired', { name: who, point: coordinateLabel(d.guess) })
				line.took = since(readable)
				break
			}
			case 'shot':
				line.text = t(d.hit ? 'admin.replay.events.hit' : 'admin.replay.events.miss', { name: who, point: coordinateLabel(d.guess), off: d.off ?? '—' })
				line.grid = { target: d.target, guess: d.guess, hit: d.hit }
				line.color = d.hit ? 'success' : 'neutral'
				break
			case 'flag': line.text = t('admin.replay.events.flag', { name: who, point: coordinateLabel(d.point) }); break
			case 'missing': line.text = t(`admin.replay.events.missing.${d.reason}`, { name: who }); line.color = 'warning'; break
			case 'returned': line.text = t('admin.replay.events.returned', { name: who }); line.color = 'info'; break
			case 'paused': line.text = t('admin.replay.events.paused'); line.color = 'warning'; break
			case 'resumed': line.text = t('admin.replay.events.resumed', { time: f.clock(d.ms) }); line.color = 'info'; break
			case 'vote': line.text = t(d.vote ? 'admin.replay.events.vote' : 'admin.replay.events.unvote', { name: who }); break
			case 'abandoned': line.text = t(`admin.reasons.${d.reason}`) + (who ? ` (${who})` : ''); line.color = 'error'; break
			case 'finished': line.text = t('admin.replay.events.finished', { outcome: t(`admin.outcomes.${d.outcome}`), scores: (d.scores as number[]).join(' – ') }); line.color = 'success'; break
		}
		all.at(-1)!.lines.push(line)
	}
	return all.filter(s => s.lines.length)
})

const confirming = ref(false)
async function remove() {
	try {
		await $fetch('/api/v1/admin/matches', { method: 'DELETE', body: { ids: [match.value.id] } })
		await navigateTo('/admin/matches')
	} catch (cause) {
		toast.add({ title: t('admin.matches.deleteFailed'), description: t(`errors.${errorCode(cause)}`), color: 'error' })
	}
}
</script>

<template>
	<UDashboardPanel id="replay">
		<template #header>
			<UDashboardNavbar :title="t('admin.replay.title')">
				<template #leading>
					<UButton to="/admin/matches" icon="i-lucide-arrow-left" color="neutral" variant="ghost" :aria-label="t('admin.nav.matches')" />
				</template>
				<template #right>
					<UButton v-if="isAdmin && match.status !== 'playing'" icon="i-lucide-trash-2" color="error" variant="subtle" :label="t('admin.matches.confirm')" @click="confirming = true" />
				</template>
			</UDashboardNavbar>
		</template>

		<template #body>
			<div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
				<AdminStat :label="t('admin.matches.mode')" :value="t(`admin.modes.${match.mode}`)" :note="f.dateTime(match.startedAt)" />
				<AdminStat :label="t('admin.matches.result')" :value="match.status === 'abandoned' ? t('admin.status.abandoned') : match.status === 'playing' ? t('admin.status.playing') : t(`admin.outcomes.${match.outcome}`)" :note="match.endReason ? t(`admin.reasons.${match.endReason}`) : undefined" />
				<AdminStat :label="t('admin.matches.score')" :value="match.mode === 'coop' ? match.scores[0] + match.scores[1] : match.scores.join(' – ')" :note="t('admin.replay.rounds', { count: match.rounds })" />
				<AdminStat :label="t('admin.matches.duration')" :value="f.clock(match.durationMs)" :note="t('admin.replay.pausesExcluded')" />
			</div>

			<UCard class="shrink-0">
				<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.matches.players') }}</h2></template>
				<ul class="flex flex-wrap gap-2">
					<li v-for="p in data?.players" :key="p.seat"><UBadge variant="outline" color="neutral" :label="`${p.username} · ${t(`seats.${match.mode}.${p.seat}`)}`" /></li>
				</ul>
			</UCard>

			<p v-if="!sections.length" class="text-sm text-muted">{{ t('admin.replay.noTimeline') }}</p>
			<UCard class="shrink-0" v-for="section in sections" :key="section.key">
				<template #header><h2 class="font-semibold text-highlighted">{{ section.title }}</h2></template>
				<ol class="divide-y divide-default">
					<li v-for="line in section.lines" :key="line.key" class="flex items-center gap-3 py-2 text-sm">
						<span class="w-12 shrink-0 font-mono text-xs text-muted tabular-nums">{{ f.clock(line.active) }}</span>
						<span class="size-2 shrink-0 rounded-full" :class="{ 'bg-success': line.color === 'success', 'bg-error': line.color === 'error', 'bg-warning': line.color === 'warning', 'bg-info': line.color === 'info', 'bg-(--ui-text-dimmed)': line.color === 'neutral' }" aria-hidden="true" />
						<span class="min-w-0 flex-1">{{ line.text }}</span>
						<UBadge v-if="line.took != null" variant="soft" color="neutral" :label="t('admin.replay.took', { time: f.clock(line.took) })" />
						<AdminGrid v-if="line.grid" v-bind="line.grid" />
					</li>
				</ol>
			</UCard>

			<UCard class="shrink-0" v-for="(letter, i) in data?.feedback" :key="i">
				<template #header><h2 class="font-semibold text-highlighted">{{ t('admin.replay.letter', { name: letter.username }) }}</h2></template>
				<dl class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
					<div v-for="r in ratings" :key="r" class="flex justify-between gap-2">
						<dt class="text-muted">{{ t(`game.feedback.ratings.${r}.label`) }}</dt>
						<dd class="tabular-nums">{{ letter[r] ?? '—' }}</dd>
					</div>
				</dl>
				<p v-if="letter.problems?.length" class="mt-2 text-sm"><span class="text-muted">{{ t('game.feedback.problems.label') }}</span> {{ letter.problems.map(p => t(`game.feedback.problems.${p}`)).join(', ') }}</p>
				<blockquote v-if="letter.comment" class="mt-2 border-l-2 border-default pl-3 text-sm italic">{{ letter.comment }}</blockquote>
			</UCard>
		</template>
	</UDashboardPanel>

	<UModal v-model:open="confirming" :title="t('admin.matches.confirmTitle', { count: 1 }, 1)" :description="t('admin.matches.confirmBody')">
		<template #footer="{ close }">
			<div class="flex w-full justify-end gap-2">
				<UButton color="neutral" variant="outline" :label="t('common.cancel')" @click="close" />
				<UButton color="error" icon="i-lucide-trash-2" :label="t('admin.matches.confirm')" @click="remove" />
			</div>
		</template>
	</UModal>
</template>
