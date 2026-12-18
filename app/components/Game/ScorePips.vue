<script setup lang="ts">
import { motion } from 'motion-v'

defineProps<{ filled: number, total: number, label: string }>()
</script>

<template>
	<span class="flex flex-wrap gap-1" role="img" :aria-label="label">
		<span v-for="i in total" :key="i" class="relative size-2.5 rounded-full ring-1 ring-(--team)">
			<motion.span v-if="i <= filled" class="absolute inset-0 rounded-full bg-(--team)" :initial="{ scale: 0 }" :animate="{ scale: 1 }" :transition="spring.pop" />
		</span>
	</span>
</template>
