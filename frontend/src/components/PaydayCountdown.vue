<script setup lang="ts">
import { computed } from 'vue';
import { longDate } from '@/lib/format';

const props = defineProps<{
  date: string;
  days: number;
  period?: { days_total: number; days_elapsed: number } | null;
  safeDaily?: string | null;
}>();
defineEmits<{ record: [] }>();

const progress = computed(() =>
  props.period && props.period.days_total ? Math.min(1, props.period.days_elapsed / props.period.days_total) : null,
);
</script>

<template>
  <div class="card flex flex-col justify-between gap-4 bg-slate-900 text-white">
    <div class="flex items-start justify-between gap-3">
      <div>
        <p class="text-xs font-medium tracking-wide text-slate-400 uppercase">Next payday</p>
        <p v-if="days === 0" class="mt-1 text-3xl font-semibold">Today 🎉</p>
        <p v-else class="mt-1 text-3xl font-semibold num">
          {{ days }} <span class="text-lg font-normal text-slate-300">{{ days === 1 ? 'day' : 'days' }}</span>
        </p>
        <p class="mt-0.5 text-sm text-slate-300">{{ longDate(date) }}</p>
      </div>
      <button class="btn bg-emerald-400 text-slate-900 hover:bg-emerald-300" @click="$emit('record')">Record payday</button>
    </div>
    <div v-if="progress !== null">
      <div class="mb-1.5 flex justify-between text-xs text-slate-400">
        <span>Cycle day {{ period!.days_elapsed }} of {{ period!.days_total }}</span>
        <span v-if="safeDaily">Safe to spend: <b class="text-white num">{{ safeDaily }}</b>/day</span>
      </div>
      <div class="h-1.5 overflow-hidden rounded-full bg-slate-700">
        <div class="h-full rounded-full bg-emerald-400" :style="{ width: `${progress * 100}%` }" />
      </div>
    </div>
  </div>
</template>
