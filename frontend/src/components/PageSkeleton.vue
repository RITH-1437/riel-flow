<script setup lang="ts">
import SkeletonBlock from './SkeletonBlock.vue';
import SkeletonList from './SkeletonList.vue';
</script>

<template>
  <div class="space-y-4" aria-busy="true" aria-label="Loading">
    <div class="flex items-center justify-between"><SkeletonBlock class="h-6 w-40" /><SkeletonBlock class="h-9 w-24 !rounded-lg" /></div>
    <div class="card card-pad"><SkeletonList :rows="8" /></div>
  </div>
</template>
