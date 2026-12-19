<script setup lang="ts">
/**
 * A shell crater as it shows on an aerial photograph: scorched halo with ejecta rays, a pale thrown-up
 * rim, and a pit lit from the top left (its far wall catches the light). Edges are roughened by noise.
 */
const props = defineProps<{ hit?: boolean, seed: number }>()
const id = useId()
const rays = Array.from({ length: 11 }, (_, i) => {
	const angle = (i * 33 + props.seed * 7) * Math.PI / 180
	const length = 34 + (i * 13 + props.seed) % 14
	return { x1: Math.cos(angle) * 18, y1: Math.sin(angle) * 18, x2: Math.cos(angle) * length, y2: Math.sin(angle) * length }
})
</script>

<template>
	<svg viewBox="-50 -50 100 100" class="overflow-visible" aria-hidden="true">
		<defs>
			<filter :id="`${id}-rough`" x="-30%" y="-30%" width="160%" height="160%">
				<feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="3" :seed="seed" />
				<feDisplacementMap in="SourceGraphic" scale="12" xChannelSelector="R" yChannelSelector="G" />
			</filter>
			<radialGradient :id="`${id}-scorch`">
				<stop offset="0" stop-color="#000" stop-opacity="0.75" />
				<stop offset="0.55" stop-color="#151515" stop-opacity="0.5" />
				<stop offset="1" stop-color="#000" stop-opacity="0" />
			</radialGradient>
			<radialGradient :id="`${id}-rim`">
				<stop offset="0.6" stop-color="#fff" stop-opacity="0" />
				<stop offset="0.78" stop-color="#eee" stop-opacity="0.9" />
				<stop offset="1" stop-color="#fff" stop-opacity="0" />
			</radialGradient>
			<linearGradient :id="`${id}-pit`" x1="0" y1="0" x2="1" y2="1">
				<stop offset="0" stop-color="#050505" />
				<stop offset="0.6" stop-color="#262626" />
				<stop offset="1" stop-color="#8f8f8f" />
			</linearGradient>
		</defs>
		<g :filter="`url(#${id}-rough)`">
			<circle :r="hit ? 50 : 42" :fill="`url(#${id}-scorch)`" />
			<g stroke="#000" stroke-opacity="0.4" stroke-width="2" stroke-linecap="round">
				<line v-for="(ray, i) in rays" :key="i" v-bind="ray" />
			</g>
			<circle r="25" :fill="`url(#${id}-rim)`" />
			<circle r="17" :fill="`url(#${id}-pit)`" />
		</g>
		<circle cx="2" cy="2" r="8" fill="#000" opacity="0.55" />
	</svg>
</template>
