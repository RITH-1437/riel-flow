<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { dayLabel, shortDate } from '@/lib/format';
import { deleteWithUndo } from '@/lib/txActions';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Transaction } from '@/types';

const props = defineProps<{ items: Transaction[]; grouped?: boolean; actions?: boolean }>();
const ref$ = useReferenceStore();
const ui = useUiStore();

/** Optimistically hidden while a delete is in flight (or undone by the refetch). */
const hidden = ref(new Set<number>());
const visible = computed(() => props.items.filter((t) => !hidden.value.has(t.id)));

const groups = computed(() => {
  if (!props.grouped) return [{ date: '', items: visible.value, spent: 0, income: 0 }];
  const map = new Map<string, { date: string; items: Transaction[]; spent: number; income: number }>();
  for (const t of visible.value) {
    let g = map.get(t.date);
    if (!g) map.set(t.date, (g = { date: t.date, items: [], spent: 0, income: 0 }));
    g.items.push(t);
    if (t.kind === 'expense') g.spent += ref$.convert(t.amount, t.currency, ref$.base);
    if (t.kind === 'income') g.income += ref$.convert(t.amount, t.currency, ref$.base);
  }
  return [...map.values()];
});

async function remove(t: Transaction) {
  try {
    await deleteWithUndo(t, () => hidden.value.add(t.id));
    ref$.reloadCycles();
  } catch (e) {
    hidden.value.delete(t.id);
    ui.fail(e);
  }
}
/** Screen-reader name for a row: note, else category, else amount. */
const rowName = (t: Transaction) => t.note || t.category_name || ref$.money(t.amount, t.currency);
const accountColor = (id: number | null) => ref$.account(id)?.color ?? '#94a3b8';
</script>

<template>
  <div>
    <section v-for="g in groups" :key="g.date">
      <header v-if="grouped" class="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-4 sm:top-15 flex items-baseline justify-between gap-3 border-b border-line bg-surface/95 px-4 pt-4 pb-2 backdrop-blur sm:-mx-5 sm:px-5">
        <h3 class="text-xs font-bold text-ink-2">{{ dayLabel(g.date) }}</h3>
        <p class="num flex gap-3 text-xs text-muted">
          <span v-if="g.income" class="text-good-ink">+{{ ref$.money(g.income, ref$.base) }}</span>
          <span v-if="g.spent">Spent {{ ref$.money(g.spent, ref$.base) }}</span>
        </p>
      </header>

      <ul class="divide-y divide-line">
        <li v-for="t in g.items" :key="t.id" class="group relative">
          <button class="flex min-h-14 w-full items-center gap-3 py-2.5 pr-1 text-left transition-colors hover:bg-hover sm:rounded-lg sm:px-2" @click="ui.openQuickAdd(t)">
            <!-- leading badge -->
            <span
              v-if="t.kind === 'transfer'"
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ink/[0.05] text-ink-2 ring-1 ring-line"
              aria-hidden="true"
            >
              <AppIcon name="swap" />
            </span>
            <span
              v-else
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold"
              :style="{ background: `${t.category_color ?? '#94a3b8'}1f`, color: t.category_color ?? '#64748b' }"
              aria-hidden="true"
            >
              {{ t.kind === 'income' ? '+' : (t.category_name ?? '?').slice(0, 1) }}
            </span>

            <!-- body -->
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[13px] font-semibold">
                {{ t.note || t.category_name || (t.kind === 'transfer' ? 'Transfer' : 'Uncategorised') }}
              </span>
              <span class="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted">
                <template v-if="t.kind === 'transfer'">
                  <span class="inline-flex min-w-0 items-center gap-1 rounded-md bg-ink/[0.05] px-1.5 py-0.5 font-semibold text-ink-2">
                    <span class="dot !h-1.5 !w-1.5" :style="{ background: accountColor(t.account_id) }" />
                    <span class="truncate">{{ t.account_name }}</span>
                    <AppIcon name="arrowRight" :size="11" class="text-faint" />
                    <span class="dot !h-1.5 !w-1.5" :style="{ background: accountColor(t.to_account_id) }" />
                    <span class="truncate">{{ t.to_account_name }}</span>
                  </span>
                  <span v-if="t.cycle_id" class="hidden shrink-0 sm:inline">· payday split</span>
                </template>
                <template v-else>
                  <span v-if="t.category_name && t.note" class="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold" :style="{ background: `${t.category_color ?? '#94a3b8'}1a`, color: '#1e293b' }">
                    <span class="dot !h-1.5 !w-1.5" :style="{ background: t.category_color ?? '#94a3b8' }" />{{ t.category_name }}
                  </span>
                  <span class="truncate">{{ t.account_name }}</span>
                </template>
                <span v-if="!grouped" class="num shrink-0">· {{ shortDate(t.date) }}</span>
              </span>
            </span>

            <!-- amount -->
            <span class="num shrink-0 text-right text-[13px] font-semibold whitespace-nowrap">
              <span v-if="t.kind === 'income'" class="text-good-ink">{{ ref$.money(t.amount, t.currency, { sign: true }) }}</span>
              <span v-else-if="t.kind === 'expense'">{{ ref$.money(-t.amount, t.currency) }}</span>
              <span v-else class="text-muted">
                {{ ref$.money(t.amount, t.currency) }}
                <span v-if="t.to_currency && t.to_currency !== t.currency" class="block text-[11px] font-medium text-muted max-sm:text-xs">→ {{ ref$.money(t.to_amount!, t.to_currency) }}</span>
              </span>
            </span>
          </button>

          <!-- inline actions (desktop hover; mobile edits by tapping the row) -->
          <div v-if="actions" class="pointer-events-none absolute top-1/2 right-1.5 hidden -translate-y-1/2 items-center gap-0.5 rounded-lg bg-surface p-0.5 opacity-0 shadow-card ring-1 ring-line transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100 sm:flex">
            <button class="btn-icon h-7 w-7" :aria-label="`Edit ${rowName(t)}`" @click="ui.openQuickAdd(t)"><AppIcon name="edit" :size="14" /></button>
            <button v-if="!t.cycle_id" class="btn-icon h-7 w-7 hover:!text-bad-ink" :aria-label="`Delete ${rowName(t)}`" @click="remove(t)"><AppIcon name="trash" :size="14" /></button>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>
