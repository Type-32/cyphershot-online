<script setup lang="ts">
import { motion } from 'motion-v'
import type { Sound } from '~/composables/useFeedback'

/** A front page of The Evening Courier: spins in like a newsreel, lands with a thud. */
const props = defineProps<{
	headline: string
	deck: string
	image?: string
	caption?: string
	/** A small notice instead of a full front page. */
	brief?: boolean
	/** Plays as the page lands. */
	sound: Sound
}>()

const { t, locale } = useI18n()
const calm = useCalm()
const feedback = useFeedback()

// Today's date, as it fell in 1944.
const today = new Date()
const dateline = new Date(1944, today.getMonth(), today.getDate())
	.toLocaleDateString(locale.value, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

onMounted(() => setTimeout(() => feedback(props.sound), calm.value ? 0 : 900))
</script>

<template>
	<motion.article
		class="newsprint mx-auto w-full max-w-2xl p-4 shadow-2xl ring-1 ring-black/15 sm:p-6"
		:class="brief ? 'max-w-md' : ''"
		:initial="calm ? { opacity: 0 } : { rotate: -540, scale: 0.08, opacity: 0 }"
		:animate="calm ? { opacity: 1 } : { rotate: -1.5, scale: 1, opacity: 1 }"
		:exit="{ opacity: 0, y: 24 }"
		:transition="calm ? { duration: 0.3 } : { duration: 0.9, ease: [0.2, 0.8, 0.3, 1] }"
		:aria-label="headline"
	>
		<header class="border-b-4 border-double border-current pb-1 text-center">
			<p class="font-masthead leading-none" :class="brief ? 'text-3xl' : 'text-4xl sm:text-6xl'">{{ t('game.desk.paper') }}</p>
			<p class="mt-1 flex justify-between gap-2 border-t border-current pt-0.5 font-news text-[0.65rem] uppercase tracking-widest">
				<span>{{ t('game.paper.edition') }}</span>
				<span class="truncate">{{ dateline }}</span>
				<span class="max-sm:hidden">{{ t('game.paper.price') }}</span>
			</p>
		</header>

		<h2 class="mt-3 text-center font-news font-bold uppercase leading-[0.95] tracking-tight text-balance" :class="brief ? 'text-3xl' : 'text-4xl sm:text-6xl'">{{ headline }}</h2>
		<p class="mt-2 border-b border-current pb-2 text-center font-news text-base italic sm:text-lg">{{ deck }}</p>

		<figure v-if="image" class="mt-3">
			<img :src="image" alt="" class="aspect-[16/9] w-full object-cover grayscale contrast-125 sepia-[.15]" aria-hidden="true">
			<figcaption v-if="caption" class="mt-1 font-news text-xs italic">{{ caption }}</figcaption>
		</figure>

		<div class="mt-3 grid gap-4" :class="$slots.aside ? 'sm:grid-cols-[minmax(0,1fr)_11rem]' : ''">
			<div class="font-news text-sm leading-snug text-pretty"><slot /></div>
			<aside v-if="$slots.aside" class="border-current sm:border-l sm:ps-4"><slot name="aside" /></aside>
		</div>

		<slot name="after" />
		<footer class="mt-4 flex justify-center border-t border-current pt-3"><slot name="footer" /></footer>
	</motion.article>
</template>
