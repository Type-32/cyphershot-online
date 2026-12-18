<script setup lang="ts">
import type { Team } from '~/utils/seats'

// Shape and label tell teams apart, so colour is never the only signal.
defineProps<{ team: Team }>()
const { t } = useI18n()
</script>

<template>
	<span :data-team="team" class="relative block aspect-square w-full text-(--team)" aria-hidden="true">
		<svg viewBox="-16 0 32 32" class="size-full overflow-visible">
			<path d="M0 2V32" stroke="var(--ui-text-highlighted)" stroke-width="2" stroke-linecap="round" />
			<path v-if="team === 'red'" d="M0 3L16 9L0 15Z" fill="currentColor" />
			<rect v-else-if="team === 'blue'" x="0" y="3" width="14" height="10" fill="currentColor" />
			<circle v-else cx="0" cy="8" r="6" fill="currentColor" />
		</svg>
		<span class="absolute top-1/2 left-1/2 pl-1 font-mono text-[0.55rem] leading-none tracking-wider text-highlighted uppercase">{{ t(`teams.${team}`) }}</span>
	</span>
</template>
