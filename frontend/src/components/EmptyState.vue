<script setup lang="ts">
import AppIcon, { type IconName } from './AppIcon.vue';

defineProps<{ icon?: IconName; title: string; body?: string; compact?: boolean }>();
</script>

<template>
  <div class="flex flex-col items-center text-center" :class="compact ? 'py-6' : 'py-12'">
    <span class="flex h-11 w-11 items-center justify-center rounded-2xl bg-canvas text-muted ring-1 ring-line">
      <AppIcon :name="icon ?? 'sparkle'" :size="20" />
    </span>
    <p class="mt-3 text-sm font-bold">{{ title }}</p>
    <p v-if="body" class="mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{{ body }}</p>
    <div v-if="$slots.default" class="mt-4 flex flex-wrap justify-center gap-2"><slot /></div>
  </div>
</template>
