<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import BudgetBars from '@/components/BudgetBars.vue';
import DashboardSkeleton from '@/components/DashboardSkeleton.vue';
import PaydayCountdown from '@/components/PaydayCountdown.vue';
import SankeyChart from '@/components/SankeyChart.vue';
import TxList from '@/components/TxList.vue';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Dashboard } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const router = useRouter();
const data = ref<Dashboard | null>(null);

async function load() {
  try {
    data.value = await api.get<Dashboard>('/dashboard');
    ref$.reloadAccounts();
  } catch (e) {
    ui.fail(e);
  }
}
watch(() => ui.dataVersion, load, { immediate: true });

const base = computed(() => data.value?.base_currency ?? 'USD');
const fmtBase = (v: number) => ref$.money(v, base.value);
const cycle = computed(() => data.value?.cycle ?? null);
const pace = computed(() => (cycle.value ? cycle.value.period.days_elapsed / cycle.value.period.days_total : null));
</script>

<template>
  <div v-if="data" class="space-y-5">
    <div class="grid gap-5 lg:grid-cols-3">
      <PaydayCountdown
        class="lg:col-span-1"
        :date="data.payday.date"
        :days="data.payday.days"
        :period="cycle?.period"
        :safe-daily="cycle ? fmtBase(cycle.totals.safe_daily_base) : null"
        @record="router.push({ name: 'rules', query: { payday: '1' } })"
      />

      <div class="card lg:col-span-2">
        <div class="flex items-baseline justify-between">
          <h2 class="card-title">Balances</h2>
          <p class="text-sm text-slate-500">
            Total <b class="text-slate-900 num">{{ fmtBase(data.net_worth_base) }}</b>
          </p>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <RouterLink
            v-for="a in data.accounts"
            :key="a.id"
            :to="{ name: 'transactions', query: { account_id: a.id } }"
            class="rounded-xl border border-slate-200 p-3 transition hover:border-slate-400"
          >
            <div class="flex items-center gap-1.5 text-xs text-slate-500">
              <span class="h-2 w-2 shrink-0 rounded-full" :style="{ background: a.color ?? '#8a8a8a' }" />
              <span class="truncate">{{ a.name }}</span>
            </div>
            <p class="mt-1 truncate text-lg font-semibold num" :class="a.balance < 0 ? 'text-red-700' : ''">
              {{ ref$.money(a.balance, a.currency) }}
            </p>
            <p v-if="a.currency !== base" class="text-xs text-slate-500 num">≈ {{ fmtBase(a.base_balance) }}</p>
          </RouterLink>
        </div>
      </div>
    </div>

    <template v-if="cycle">
      <div class="grid gap-5 lg:grid-cols-3">
        <div class="card lg:col-span-2">
          <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="card-title">This cycle's flow</h2>
            <p class="text-xs text-slate-500">
              {{ shortDate(cycle.cycle.start_date) }} – {{ shortDate(cycle.cycle.end_date) }} · in {{ base }}
            </p>
          </div>
          <SankeyChart :data="cycle.sankey" :format="fmtBase" />
          <dl class="mt-3 grid grid-cols-3 gap-3 border-t border-slate-100 pt-3 text-sm">
            <div>
              <dt class="text-xs text-slate-500">Income</dt>
              <dd class="font-semibold num">{{ fmtBase(cycle.totals.income_base) }}</dd>
            </div>
            <div>
              <dt class="text-xs text-slate-500">Spent</dt>
              <dd class="font-semibold num">{{ fmtBase(cycle.totals.expense_base) }}</dd>
            </div>
            <div>
              <dt class="text-xs text-slate-500">Net</dt>
              <dd class="font-semibold num" :class="cycle.totals.net_base < 0 ? 'text-red-700' : 'text-emerald-700'">
                {{ ref$.money(cycle.totals.net_base, base, { sign: true }) }}
              </dd>
            </div>
          </dl>
        </div>

        <div class="card">
          <h2 class="card-title mb-4">Budgets</h2>
          <BudgetBars :budgets="cycle.budgets" :pace="pace" />
        </div>
      </div>

      <div class="grid gap-5 lg:grid-cols-3">
        <div class="card">
          <h2 class="card-title mb-3">Spending by category</h2>
          <table class="w-full text-sm">
            <tbody>
              <tr v-for="c in cycle.by_category" :key="String(c.category_id)" class="border-t border-slate-100 first:border-0">
                <td class="py-1.5">
                  <RouterLink
                    :to="{ name: 'transactions', query: { cycle_id: cycle.cycle.id, category_id: c.category_id ?? 'none' } }"
                    class="flex items-center gap-2 hover:underline"
                  >
                    <span class="h-2.5 w-2.5 rounded-sm" :style="{ background: c.color ?? '#8a8a8a' }" />{{ c.name }}
                  </RouterLink>
                </td>
                <td class="py-1.5 text-right num">{{ fmtBase(c.base) }}</td>
                <td class="w-12 py-1.5 text-right text-xs text-slate-500 num">
                  {{ cycle.totals.expense_base ? Math.round((c.base / cycle.totals.expense_base) * 100) : 0 }}%
                </td>
              </tr>
              <tr v-if="!cycle.by_category.length">
                <td class="py-2 text-slate-500">No spending yet.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="card lg:col-span-2">
          <div class="mb-2 flex items-baseline justify-between">
            <h2 class="card-title">Recent</h2>
            <RouterLink to="/transactions" class="text-xs font-medium text-slate-600 hover:underline">View all →</RouterLink>
          </div>
          <TxList :items="data.recent" />
        </div>
      </div>
    </template>

    <div v-else class="card text-center">
      <h2 class="text-lg font-semibold">No pay cycle yet</h2>
      <p class="mx-auto mt-1 max-w-md text-sm text-slate-600">
        Record your first payday. It logs your salary and automatically splits it across your accounts using your allocation rules.
      </p>
      <RouterLink :to="{ name: 'rules', query: { payday: '1' } }" class="btn-primary mt-4">Record payday</RouterLink>
      <div v-if="data.recent.length" class="mt-6 text-left">
        <TxList :items="data.recent" />
      </div>
    </div>
  </div>
  <DashboardSkeleton v-else />
</template>
