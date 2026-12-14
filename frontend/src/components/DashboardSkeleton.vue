<script setup lang="ts">
import SkeletonBlock from './SkeletonBlock.vue';
import SkeletonList from './SkeletonList.vue';
</script>

<template>
  <div class="space-y-5" aria-busy="true" aria-label="Loading dashboard">
    <div class="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <!-- payday countdown -->
      <div class="flex flex-col justify-between gap-4 rounded-2xl bg-ink p-5 sm:p-6">
        <div class="flex items-start justify-between">
          <div class="space-y-2">
            <div class="skeleton-dark h-3 w-20 rounded" />
            <div class="skeleton-dark h-8 w-24 rounded" />
            <div class="skeleton-dark h-3.5 w-32 rounded" />
          </div>
          <div class="skeleton-dark h-9 w-28 rounded-lg" />
        </div>
        <div class="skeleton-dark h-1.5 w-full rounded-full" />
      </div>
      <!-- balances -->
      <div class="card card-pad lg:col-span-2">
        <div class="flex justify-between"><SkeletonBlock class="h-4 w-20" /><SkeletonBlock class="h-4 w-28" /></div>
        <div class="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div v-for="i in 4" :key="i" class="space-y-2 rounded-xl border border-line p-3">
            <SkeletonBlock class="h-3 w-3/4" />
            <SkeletonBlock class="h-5 w-2/3" />
          </div>
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <!-- sankey -->
      <div class="card card-pad lg:col-span-2">
        <div class="mb-4 flex justify-between"><SkeletonBlock class="h-4 w-32" /><SkeletonBlock class="h-3 w-36" /></div>
        <div class="flex h-72 items-stretch justify-between gap-6 sm:h-80">
          <SkeletonBlock class="w-2.5 !rounded-sm" />
          <div class="flex flex-col justify-around"><SkeletonBlock v-for="i in 4" :key="i" class="h-10 w-2.5 !rounded-sm" /></div>
          <div class="flex flex-col justify-around"><SkeletonBlock v-for="i in 6" :key="i" class="h-6 w-2.5 !rounded-sm" /></div>
        </div>
        <div class="mt-3 grid grid-cols-3 gap-3 border-t border-line pt-3">
          <div v-for="i in 3" :key="i" class="space-y-1.5"><SkeletonBlock class="h-3 w-12" /><SkeletonBlock class="h-4 w-20" /></div>
        </div>
      </div>
      <!-- budgets -->
      <div class="card card-pad space-y-5">
        <SkeletonBlock class="h-4 w-20" />
        <div v-for="i in 5" :key="i" class="space-y-1.5">
          <div class="flex justify-between"><SkeletonBlock class="h-3.5 w-28" /><SkeletonBlock class="h-3.5 w-20" /></div>
          <SkeletonBlock class="h-2.5 w-full !rounded-full" />
        </div>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <div class="card card-pad space-y-3">
        <SkeletonBlock class="h-4 w-36" />
        <div v-for="i in 5" :key="i" class="flex justify-between"><SkeletonBlock class="h-3.5 w-28" /><SkeletonBlock class="h-3.5 w-14" /></div>
      </div>
      <div class="card card-pad lg:col-span-2">
        <SkeletonBlock class="mb-2 h-4 w-16" />
        <SkeletonList :rows="5" />
      </div>
    </div>
  </div>
</template>
