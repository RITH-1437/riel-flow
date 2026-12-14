<script setup lang="ts">
import { shortDate } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Transaction } from '@/types';

defineProps<{ items: Transaction[] }>();
const ref$ = useReferenceStore();
const ui = useUiStore();
</script>

<template>
  <ul class="divide-y divide-slate-100">
    <li v-for="t in items" :key="t.id">
      <button class="flex w-full items-center gap-3 rounded-lg px-1 py-2.5 text-left hover:bg-slate-50" @click="ui.openQuickAdd(t)">
        <span
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
          :style="{ background: t.kind === 'transfer' ? '#64748b' : (t.category_color ?? '#8a8a8a') }"
          aria-hidden="true"
        >
          {{ t.kind === 'transfer' ? '⇄' : (t.category_name ?? '?').slice(0, 1) }}
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate text-sm font-medium text-slate-900">
            {{ t.note || t.category_name || (t.kind === 'transfer' ? 'Transfer' : 'Uncategorised') }}
          </span>
          <span class="block truncate text-xs text-slate-500">
            {{ shortDate(t.date) }} ·
            <template v-if="t.kind === 'transfer'">{{ t.account_name }} → {{ t.to_account_name }}</template>
            <template v-else>{{ t.account_name }}<template v-if="t.note && t.category_name"> · {{ t.category_name }}</template></template>
          </span>
        </span>
        <span class="shrink-0 text-right text-sm font-medium num">
          <span v-if="t.kind === 'income'" class="text-emerald-700">{{ ref$.money(t.amount, t.currency, { sign: true }) }}</span>
          <span v-else-if="t.kind === 'expense'">{{ ref$.money(-t.amount, t.currency) }}</span>
          <span v-else class="text-slate-600">
            {{ ref$.money(t.amount, t.currency) }}
            <span v-if="t.to_currency && t.to_currency !== t.currency" class="block text-xs text-slate-500">→ {{ ref$.money(t.to_amount!, t.to_currency) }}</span>
          </span>
        </span>
      </button>
    </li>
    <li v-if="!items.length" class="py-6 text-center text-sm text-slate-500">No transactions.</li>
  </ul>
</template>
