<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'
import type { MatchView } from '#shared/rooms'

/** One match command as a button: in-flight state, applied result, reason and manual retry beside it on failure. */
const props = defineProps<{
	command: 'redraw' | 'accept' | 'quit' | 'abandon-vote' | 'return'
	body?: object
	label: string
	icon?: string
	color?: ButtonProps['color']
	variant?: ButtonProps['variant']
	disabled?: boolean
	/** Inactivity warning: this is the control the server waits for. */
	pulse?: boolean
	block?: boolean
}>()
const emit = defineEmits<{ done: [MatchView] }>()

const { t } = useI18n()
const feedback = useFeedback()
const { game, applyGame, refresh, predict } = useRoomContext()

// Accepting the cards and voting show at once; the server confirms or the undo runs.
function guess(body: object) {
	if (props.command !== 'accept' && props.command !== 'abandon-vote') return
	return predict((view) => {
		const match = view.match
		if (!match || !('board' in match)) return view
		const { seat, board, pause } = match
		if (props.command === 'accept') {
			return { ...view, match: { ...match, board: { ...board, accepted: [...board.accepted, seat], actions: board.actions.filter(a => a !== 'accept') } } }
		}
		const votes = pause?.votes.filter(s => s !== seat) ?? []
		if ('vote' in body && body.vote) votes.push(seat)
		return { ...view, match: { ...match, pause: pause && { ...pause, votes } } }
	})
}
const { run, retry, pending, code, canRetry, held } = useCommand<MatchView>(() => `games/${game.value?.id}/${props.command}`, guess)
resendOnResume(game, { held }, () => settle(retry()))
const shaking = ref(false)
const button = useTemplateRef('button')

async function settle(request: Promise<MatchView | undefined>) {
	const view = await request
	if (view) {
		applyGame(view)
		emit('done', view)
		return
	}
	if (!code.value) return
	// Refused only because the match is paused: sent again when play resumes.
	if (held.value) return void refresh()
	shaking.value = true
	// The match moved on: fetch the latest state so the control re-deals.
	if (code.value === 'STALE_ACTION' || code.value === 'ALREADY_SUBMITTED') void refresh()
}

function press() {
	feedback('press')
	void settle(run(props.body))
}

defineExpose({ focus: () => (button.value?.$el as HTMLElement | undefined)?.focus() })
</script>

<template>
	<div class="flex flex-col gap-1" :class="block ? 'items-stretch' : 'items-start'">
		<UButton
			ref="button"
			:label="label"
			:icon="icon"
			:color="color"
			:variant="variant"
			:block="block"
			:loading="pending || held"
			:disabled="disabled"
			:class="{ 'animate-nudge': shaking, 'animate-breathe': pulse && !pending }"
			@animationend="shaking = false"
			@click="press"
		/>
		<p v-if="held" role="status" class="text-xs text-warning">{{ t('game.pause.held') }}</p>
		<p v-else-if="code" role="alert" class="flex flex-wrap items-center gap-2 text-xs text-error">
			{{ t(`errors.${code}`) }}
			<UButton v-if="canRetry" size="xs" variant="link" color="error" :label="t('common.retry')" :loading="pending" @click="settle(retry())" />
		</p>
	</div>
</template>
