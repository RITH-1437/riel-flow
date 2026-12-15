<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import AppIcon from './AppIcon.vue';
import { api } from '@/lib/api';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { TxPage } from '@/types';

/** First-run checklist on Home. Every step ticks itself from real data (or a localStorage flag). */
const ref$ = useReferenceStore();
const ui = useUiStore();

const KEY = { settings: 'sf:ob:settings', rules: 'sf:ob:rules', dismissed: 'sf:ob:dismissed', done: 'sf:ob:done' };
const flag = (k: string) => !!localStorage.getItem(k);

const settingsOk = ref(flag(KEY.settings));
const rulesSeen = ref(flag(KEY.rules));
const hidden = ref(flag(KEY.dismissed) || flag(KEY.done));
const open = ref(true);

/** null until we've asked the server whether any expense exists. */
const hasExpense = ref<boolean | null>(null);
async function checkExpense() {
  if (hidden.value || hasExpense.value) return;
  try {
    hasExpense.value = (await api.get<TxPage>('/transactions?kind=expense&limit=1')).count > 0;
  } catch {
    hasExpense.value = false;
  }
}
watch(() => ui.dataVersion, checkExpense, { immediate: true });

const hasCycle = computed(() => ref$.cycles.length > 0);

interface Step {
  key: string;
  title: string;
  done: boolean;
  action: string;
  to?: RouteLocationRaw;
  run?: () => void;
}
const steps = computed<Step[]>(() => [
  { key: 'settings', title: 'Set your salary and payday', done: settingsOk.value || hasCycle.value, action: 'Check', to: '/settings#pay-cycle' },
  {
    key: 'wallets',
    title: "Add what's in your wallets today",
    done: ref$.accounts.some((a) => a.opening_balance !== 0) || hasCycle.value,
    action: 'Add balances',
    to: '/settings#wallets',
  },
  { key: 'rules', title: 'Choose how your salary is split', done: rulesSeen.value || hasCycle.value, action: 'Review split', to: { name: 'rules' } },
  { key: 'payday', title: 'Record your first payday', done: hasCycle.value, action: 'Record payday', to: { name: 'rules', query: { payday: '1' } } },
  { key: 'expense', title: 'Log your first expense', done: !!hasExpense.value, action: 'Add expense', run: () => ui.openQuickAdd(null, { kind: 'expense' }) },
]);
const doneCount = computed(() => steps.value.filter((s) => s.done).length);
const allDone = computed(() => hasExpense.value !== null && doneCount.value === steps.value.length);

watch(
  allDone,
  (v) => {
    if (!v || hidden.value) return;
    localStorage.setItem(KEY.done, '1');
    hidden.value = true;
    ui.toast("You're all set");
  },
  { immediate: true },
);

function looksRight() {
  localStorage.setItem(KEY.settings, '1');
  settingsOk.value = true;
}
function dismiss() {
  localStorage.setItem(KEY.dismissed, '1');
  hidden.value = true;
}
</script>

<template>
  <section v-if="!hidden" class="card">
    <div class="flex items-center gap-2 px-4 pt-3.5 sm:px-5">
      <button type="button" class="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left" :aria-expanded="open" @click="open = !open">
        <h2 class="section-title">
          Get started · <span class="num">{{ doneCount }}</span> of <span class="num">{{ steps.length }}</span> done
        </h2>
        <AppIcon name="chevronDown" :size="14" class="text-muted transition-transform" :class="open ? 'rotate-180' : ''" />
      </button>
      <button type="button" class="btn-ghost -mr-2 shrink-0 text-muted max-sm:h-11" @click="dismiss">Hide</button>
    </div>
    <div class="mx-4 mt-1 h-1 overflow-hidden rounded-full bg-ink/[0.06] sm:mx-5" role="progressbar" :aria-valuenow="doneCount" aria-valuemin="0" :aria-valuemax="steps.length" aria-label="Getting started progress">
      <div class="h-full rounded-full bg-good transition-[width] duration-300" :style="{ width: `${(doneCount / steps.length) * 100}%` }" />
    </div>

    <div v-if="open" class="px-4 pt-3 pb-2 sm:px-5">
      <p class="text-[13px] text-muted">
        Salary Flow splits each paycheck into your wallets, then helps you spend at a steady pace. These 5 steps take about 3 minutes.
      </p>
      <ol class="mt-2 divide-y divide-line">
        <li v-for="(s, i) in steps" :key="s.key" class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <span
            class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
            :class="s.done ? 'bg-good text-white' : 'text-muted ring-1 ring-line-strong'"
            :aria-label="s.done ? 'Done' : 'Not done yet'"
          >
            <AppIcon v-if="s.done" name="check" :size="13" />
            <span v-else class="num">{{ i + 1 }}</span>
          </span>
          <span class="min-w-[8rem] flex-1 text-[13px] font-semibold" :class="s.done ? 'text-muted line-through decoration-line-strong' : ''">{{ s.title }}</span>
          <span class="ml-auto flex shrink-0 items-center gap-1">
            <button v-if="s.key === 'settings' && !s.done" type="button" class="btn-ghost max-sm:h-11 max-sm:px-2.5" @click="looksRight">Looks right</button>
            <RouterLink v-if="s.to" :to="s.to" class="max-sm:h-11 max-sm:px-3" :class="s.done ? 'btn-ghost' : 'btn-secondary'">{{ s.action }}</RouterLink>
            <button v-else type="button" class="max-sm:h-11 max-sm:px-3" :class="s.done ? 'btn-ghost' : 'btn-secondary'" @click="s.run?.()">{{ s.action }}</button>
          </span>
        </li>
      </ol>
    </div>
  </section>
</template>
