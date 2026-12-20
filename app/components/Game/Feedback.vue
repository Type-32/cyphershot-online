<script setup lang="ts">
import { problems, ratings, similarGames, type FeedbackBody, type FeedbackStatus } from '#shared/feedback'
import type { ErrorCode } from '#shared/errors'

/** Optional end-of-match form, on newsprint. Closed until the player opens it; skipping costs nothing. */
const props = defineProps<{ gameId: string, abandoned?: boolean }>()

const { t } = useI18n()
const url = computed(() => `/api/v1/games/${props.gameId}/feedback`)
const { data: status } = useFetch<FeedbackStatus>(url, { server: false, key: `feedback-${props.gameId}` })

const open = ref(false)
const sending = ref(false)
const error = ref<ErrorCode | null>(null)
const answers = reactive<Partial<Record<typeof ratings[number], number>>>({})
const picked = reactive({ problems: [] as NonNullable<FeedbackBody['problems']>, similar: [] as NonNullable<FeedbackBody['similar']> })
const comment = ref('')

const scale = [1, 2, 3, 4, 5].map(value => ({ label: String(value), value }))
const questions = computed(() => props.abandoned ? [] : ratings)

async function send() {
	sending.value = true
	error.value = null
	const body: FeedbackBody = {
		...answers,
		comment: comment.value.trim() || undefined,
		problems: props.abandoned ? picked.problems : undefined,
		similar: status.value?.askSimilar ? picked.similar : undefined,
	}
	try {
		status.value = await $fetch<FeedbackStatus>(url.value, { method: 'POST', body })
		open.value = false
	} catch (cause) {
		error.value = errorCode(cause)
	} finally {
		sending.value = false
	}
}
</script>

<template>
	<section class="mt-4 border-t border-current pt-3 font-news" :aria-label="t('game.feedback.title')">
		<p v-if="status?.given" class="text-center text-sm italic" role="status">{{ t('game.feedback.thanks') }}</p>
		<div v-else-if="!open" class="flex flex-col items-center gap-1">
			<UButton color="neutral" variant="outline" class="text-inherit! ring-current/40!" icon="i-lucide-pencil-line" :label="t(abandoned ? 'game.feedback.openAbandoned' : 'game.feedback.open')" @click="open = true" />
			<p class="text-xs italic">{{ t('game.feedback.notice') }}</p>
		</div>

		<form v-else class="space-y-4" @submit.prevent="send">
			<h3 class="text-center text-lg font-bold uppercase tracking-wide">{{ t(abandoned ? 'game.feedback.headingAbandoned' : 'game.feedback.heading') }}</h3>

			<div v-if="questions.length" class="grid gap-3 sm:grid-cols-2">
				<fieldset v-for="name in questions" :key="name" class="w-fit space-y-1">
					<legend class="text-sm font-bold">{{ t(`game.feedback.ratings.${name}.label`) }}</legend>
					<URadioGroup v-model="answers[name]" :items="scale" orientation="horizontal" size="sm" :ui="{ fieldset: 'gap-x-3', label: 'text-inherit' }" />
					<p class="flex justify-between text-[0.7rem] italic">
						<span>{{ t(`game.feedback.ratings.${name}.low`) }}</span><span>{{ t(`game.feedback.ratings.${name}.high`) }}</span>
					</p>
				</fieldset>
			</div>

			<fieldset v-if="abandoned" class="space-y-1">
				<legend class="text-sm font-bold">{{ t('game.feedback.problems.label') }}</legend>
				<UCheckboxGroup v-model="picked.problems" :items="problems.map(value => ({ value, label: t(`game.feedback.problems.${value}`) }))" orientation="horizontal" size="sm" :ui="{ fieldset: 'flex-wrap gap-x-4 gap-y-1', label: 'text-inherit' }" />
			</fieldset>

			<fieldset v-if="status?.askSimilar" class="space-y-1">
				<legend class="text-sm font-bold">{{ t('game.feedback.similar.label') }}</legend>
				<UCheckboxGroup v-model="picked.similar" :items="similarGames.map(value => ({ value, label: t(`game.feedback.similar.${value}`) }))" orientation="horizontal" size="sm" :ui="{ fieldset: 'flex-wrap gap-x-4 gap-y-1', label: 'text-inherit' }" />
			</fieldset>

			<label class="block space-y-1">
				<span class="text-sm font-bold">{{ t('game.feedback.comment') }}</span>
				<UTextarea v-model="comment" :maxlength="1000" :rows="3" autoresize class="w-full" :ui="{ base: 'bg-white/50 text-inherit ring-current/30' }" />
			</label>

			<p v-if="error" role="alert" class="text-sm text-error">{{ t(`errors.${error}`) }}</p>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<p class="text-xs italic">{{ t('game.feedback.notice') }}</p>
				<div class="flex gap-2">
					<UButton color="neutral" variant="ghost" class="text-inherit!" :label="t('common.cancel')" @click="open = false" />
					<UButton type="submit" icon="i-lucide-send" :label="t('game.feedback.send')" :loading="sending" />
				</div>
			</div>
		</form>
	</section>
</template>
