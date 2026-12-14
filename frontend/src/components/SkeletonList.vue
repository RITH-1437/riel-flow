<script setup lang="ts">
import SkeletonBlock from './SkeletonBlock.vue';

/** Placeholder for TxList-style rows: avatar · two text lines · amount. */
withDefaults(defineProps<{ rows?: number }>(), { rows: 6 });
</script>

<template>
  <ul class="divide-y divide-slate-100" aria-busy="true" aria-label="Loading">
    <li v-for="i in rows" :key="i" class="flex items-center gap-3 px-1 py-2.5">
      <SkeletonBlock class="h-8 w-8 shrink-0 !rounded-full" />
      <div class="flex-1 space-y-1.5">
        <SkeletonBlock class="h-3.5" :style="{ width: `${40 + ((i * 17) % 35)}%` }" />
        <SkeletonBlock class="h-3" :style="{ width: `${25 + ((i * 11) % 20)}%` }" />
      </div>
      <SkeletonBlock class="h-4 w-16 shrink-0" />
    </li>
  </ul>
</template>
