<script setup lang="ts">
import { useReferenceStore } from '@/stores/reference';
import type { Budget } from '@/types';

/** One bar per funded account: spent vs allocated this cycle, with a pace marker for "where you should be". */
defineProps<{ budgets: Budget[]; pace: number | null }>();
const ref$ = useReferenceStore();
const pct = (b: Budget) => (b.allocated > 0 ? Math.min(1, b.spent / b.allocated) : b.spent > 0 ? 1 : 0);
const over = (b: Budget) => b.spent > b.allocated;
const ahead = (b: Budget, pace: number | null) => pace !== null && !over(b) && b.allocated > 0 && b.spent / b.allocated > pace + 0.1;
</script>

<template>
  <ul class="space-y-4">
    <li v-for="b in budgets" :key="b.account_id">
      <div class="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <div class="min-w-0">
          <span class="font-medium text-slate-800">{{ b.account_name }}</span>
          <span class="ml-1.5 truncate text-xs text-slate-500">{{ b.label }}</span>
        </div>
        <div class="shrink-0 text-right num">
          <span class="text-slate-900">{{ ref$.money(b.spent, b.currency) }}</span>
          <span class="text-slate-500"> / {{ ref$.money(b.allocated, b.currency) }}</span>
        </div>
      </div>
      <div class="relative h-2.5 rounded-full bg-slate-100" :title="`${Math.round(pct(b) * 100)}% used`">
        <div
          class="h-full rounded-full transition-[width]"
          :style="{ width: `${pct(b) * 100}%`, background: over(b) ? '#dc3c3d' : (b.color ?? '#257de0') }"
        />
        <div
          v-if="pace !== null && b.kind !== 'savings' && b.kind !== 'investment'"
          class="absolute -top-0.5 h-3.5 w-0.5 rounded bg-slate-500"
          :style="{ left: `calc(${pace * 100}% - 1px)` }"
          title="Even-pace marker: where spending would be if spread evenly over the cycle"
        />
      </div>
      <p class="mt-1 text-xs num" :class="over(b) ? 'font-medium text-red-700' : 'text-slate-500'">
        <template v-if="over(b)">⚠ Over by {{ ref$.money(-b.remaining, b.currency) }}</template>
        <template v-else>
          {{ ref$.money(b.remaining, b.currency) }} left
          <span v-if="ahead(b, pace)" class="text-amber-700">· ▲ spending ahead of pace</span>
        </template>
      </p>
    </li>
    <li v-if="!budgets.length" class="text-sm text-slate-500">No allocations in this cycle.</li>
  </ul>
</template>
