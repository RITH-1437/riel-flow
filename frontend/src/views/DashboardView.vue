<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppIcon from '@/components/AppIcon.vue';
import BudgetBars from '@/components/BudgetBars.vue';
import DashboardSkeleton from '@/components/DashboardSkeleton.vue';
import EmptyState from '@/components/EmptyState.vue';
import GettingStarted from '@/components/GettingStarted.vue';
import PaydayCountdown from '@/components/PaydayCountdown.vue';
import SankeyChart from '@/components/SankeyChart.vue';
import TxList from '@/components/TxList.vue';
import { api } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Account, Dashboard } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const router = useRouter();
const data = ref<Dashboard | null>(null);
const loadError = ref(false);

async function load() {
  try {
    data.value = await api.get<Dashboard>('/dashboard');
    loadError.value = false;
  } catch (e) {
    // First load failed: show a retry card instead of an endless skeleton. Later refreshes keep the old data.
    if (data.value) ui.fail(e);
    else loadError.value = true;
  }
}
watch(() => ui.dataVersion, load, { immediate: true });

const base = computed(() => data.value?.base_currency ?? ref$.base);
const fmtBase = (v: number) => ref$.money(v, base.value);
const cycle = computed(() => data.value?.cycle ?? null);
const pace = computed(() => (cycle.value ? cycle.value.period.days_elapsed / cycle.value.period.days_total : null));

// Live balances come from the store so optimistic updates show instantly.
const accounts = computed<Account[]>(() => ref$.activeAccounts);

// Display currency toggle for the total (USD / KHR).
const DISPLAY = 'sf:displayCurrency';
const display = ref(localStorage.getItem(DISPLAY) ?? ref$.base);
watch(display, (v) => localStorage.setItem(DISPLAY, v));
const displayOptions = computed(() => [ref$.base, ...(ref$.secondary ? [ref$.secondary] : [])]);
const total = computed(() =>
  accounts.value.reduce((s, a) => s + ref$.convert(a.balance, a.currency, display.value), 0),
);
const otherOf = (code: string) => (code === ref$.base ? ref$.secondary : ref$.base);

// A spending wallet is "low" when it's empty or nearly drained for this cycle.
function isLow(a: Account) {
  if (a.kind === 'savings' || a.kind === 'investment') return false;
  if (a.balance <= 0) return true;
  const b = cycle.value?.budgets.find((x) => x.account_id === a.id);
  return !!b && b.allocated > 0 && a.balance < b.allocated * 0.15;
}
function topUp(accountId: number) {
  const from = ref$.settings?.default_income_account_id ?? null;
  ui.openQuickAdd(null, { kind: 'transfer', to_account_id: accountId, account_id: from !== accountId ? from : null });
}
</script>

<template>
  <div v-if="data" class="space-y-5">
    <div class="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 class="text-[22px] font-bold tracking-tight">Home</h1>
        <p class="mt-0.5 text-[13px] text-muted">Your money right now and how this pay cycle is going.</p>
        <p v-if="cycle" class="num mt-0.5 text-xs text-muted">
          Cycle {{ shortDate(cycle.cycle.start_date) }} – {{ shortDate(cycle.cycle.end_date) }}
        </p>
      </div>
    </div>

    <GettingStarted />

    <!-- hero + balances -->
    <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
      <PaydayCountdown
        class="lg:col-span-5"
        :date="data.payday.date"
        :days="data.payday.days"
        :period="cycle?.period"
        :safe-daily="cycle ? fmtBase(cycle.totals.safe_daily_base) : null"
        :spendable-remaining="cycle ? fmtBase(cycle.totals.spendable_remaining_base) : null"
        @record="router.push({ name: 'rules', query: { payday: '1' } })"
      />

      <section class="card card-pad lg:col-span-7">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0">
            <h2 class="section-title">Balances</h2>
            <p class="mt-0.5 text-xs text-muted">Everything you hold — not the same as this cycle's budget.</p>
          </div>
          <div v-if="displayOptions.length > 1" class="segmented" role="radiogroup" aria-label="Display currency">
            <button v-for="c in displayOptions" :key="c" role="radio" class="seg hit num !h-7 !px-2.5 text-xs max-sm:!h-9" :aria-checked="display === c" @click="display = c">{{ c }}</button>
          </div>
        </div>
        <p class="num mt-3 truncate text-[26px] leading-tight font-semibold tracking-tight min-[400px]:text-[30px]">{{ ref$.money(total, display) }}</p>
        <p v-if="otherOf(display)" class="num text-xs text-muted">≈ {{ ref$.money(ref$.convert(total, display, otherOf(display)!), otherOf(display)!) }}</p>

        <div class="mt-4 grid grid-cols-2 gap-2 min-[400px]:gap-2.5 sm:grid-cols-3">
          <div
            v-for="a in accounts"
            :key="a.id"
            class="group relative flex min-w-0 flex-col rounded-xl border border-line bg-surface p-2.5 transition hover:border-line-strong min-[400px]:p-3"
            :class="isLow(a) ? 'border-warn/40 bg-warn/[0.04]' : ''"
          >
            <RouterLink :to="{ name: 'transactions', query: { account_id: a.id } }" class="absolute inset-0 rounded-xl" :aria-label="`${a.name} transactions`" />
            <p class="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-ink-2">
              <span class="dot" :style="{ background: a.color ?? '#94a3b8' }" />
              <span class="truncate">{{ a.name }}</span>
            </p>
            <p class="num mt-2 truncate text-[15px] font-semibold min-[400px]:text-[17px]" :class="a.balance < 0 ? 'text-bad-ink' : ''">{{ ref$.money(a.balance, a.currency) }}</p>
            <p v-if="otherOf(a.currency)" class="num truncate text-[11px] text-muted max-sm:text-xs">≈ {{ ref$.money(ref$.convert(a.balance, a.currency, otherOf(a.currency)!), otherOf(a.currency)!) }}</p>
            <button
              v-if="isLow(a)"
              class="hit relative z-[1] mt-2 inline-flex h-9 items-center gap-1 self-start rounded-md bg-ink px-2.5 text-xs font-semibold text-white hover:bg-ink-2 sm:h-7 sm:px-2 sm:text-[11px]"
              @click="topUp(a.id)"
            >
              <AppIcon name="swap" :size="12" />Top up
            </button>
          </div>
        </div>
      </section>
    </div>

    <template v-if="cycle">
      <!-- flow + budgets -->
      <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <section class="card lg:col-span-8">
          <div class="card-pad pb-0">
            <div class="flex flex-wrap items-baseline justify-between gap-2">
              <h2 class="section-title">Where your money went</h2>
              <p class="text-xs text-muted">Tap a band for amounts · in <span class="num">{{ base }}</span></p>
            </div>
            <p class="mt-0.5 text-xs text-muted">What you had and earned (left), through your wallets (middle), to spending and what's left (right).</p>
          </div>
          <div class="pt-2 sm:px-4">
            <!-- phones: keep the chart readable and let it scroll sideways -->
            <div v-if="cycle.sankey.links.length" class="overflow-x-auto overscroll-x-contain px-2 [scrollbar-width:thin] sm:px-0">
              <SankeyChart class="min-w-[600px] sm:min-w-0" :data="cycle.sankey" :format="fmtBase" :format-native="ref$.money" />
            </div>
            <p v-if="cycle.sankey.links.length" class="px-4 pt-1 text-xs text-muted sm:hidden">Swipe the chart sideways to see where it all went →</p>
            <EmptyState v-else icon="split" title="No money has moved yet" body="After your first payday, this shows how your salary moves into each wallet and what you spend it on.">
              <RouterLink :to="{ name: 'rules', query: { payday: '1' } }" class="btn-primary">Record payday</RouterLink>
            </EmptyState>
          </div>
          <dl class="grid grid-cols-2 border-t border-line sm:grid-cols-4">
            <div class="border-line px-4 py-3.5 sm:border-r sm:px-5">
              <dt class="eyebrow">Income</dt>
              <dd class="num mt-1 text-[15px] font-semibold">{{ fmtBase(cycle.totals.income_base) }}</dd>
              <dd class="mt-0.5 text-[11px] leading-snug text-muted">Salary and other money in</dd>
            </div>
            <div class="border-l border-line px-4 py-3.5 sm:border-r sm:border-l-0 sm:px-5">
              <dt class="eyebrow">Spent</dt>
              <dd class="num mt-1 text-[15px] font-semibold">{{ fmtBase(cycle.totals.expense_base) }}</dd>
              <dd class="mt-0.5 text-[11px] leading-snug text-muted">All expenses this cycle</dd>
            </div>
            <div class="border-t border-line px-4 py-3.5 sm:border-t-0 sm:border-r sm:px-5">
              <dt class="eyebrow">Left over</dt>
              <dd class="num mt-1 text-[15px] font-semibold" :class="cycle.totals.net_base < 0 ? 'text-bad-ink' : 'text-good-ink'">
                {{ ref$.money(cycle.totals.net_base, base, { sign: true }) }}
              </dd>
              <dd class="mt-0.5 text-[11px] leading-snug text-muted">Income minus spent</dd>
            </div>
            <div class="border-t border-l border-line px-4 py-3.5 sm:border-t-0 sm:border-l-0 sm:px-5">
              <dt class="eyebrow">{{ cycle.is_open ? 'In wallets now' : 'In wallets at end' }}</dt>
              <dd class="num mt-1 text-[15px] font-semibold">{{ fmtBase(cycle.totals.in_wallets_base) }}</dd>
              <dd class="mt-0.5 text-[11px] leading-snug text-muted">{{ fmtBase(cycle.totals.spendable_remaining_base) }} of it still to spend</dd>
            </div>
          </dl>
        </section>

        <section class="card card-pad lg:col-span-4">
          <div class="mb-4">
            <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h2 class="section-title">Wallet budgets</h2>
              <p class="flex items-center gap-1.5 text-[11px] text-muted max-sm:text-xs"><span class="inline-block h-3 w-[2px] rounded bg-ink/60" />Where you should be today</p>
            </div>
            <p class="mt-0.5 text-xs text-muted">Money each wallet got this payday vs. what you've spent from it.</p>
          </div>
          <BudgetBars v-if="cycle.budgets.length" :budgets="cycle.budgets" :pace="pace" @top-up="topUp" />
          <EmptyState v-else compact icon="split" title="No allocations this cycle" body="Add rules on the Payday page to split your salary into wallets.">
            <RouterLink to="/rules" class="btn-secondary">Review split</RouterLink>
          </EmptyState>
        </section>
      </div>

      <!-- categories + recent -->
      <div class="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <section class="card card-pad lg:col-span-4">
          <h2 class="section-title mb-3">Spending by category</h2>
          <ul v-if="cycle.by_category.length" class="space-y-3">
            <li v-for="c in cycle.by_category" :key="String(c.category_id)">
              <RouterLink :to="{ name: 'transactions', query: { cycle_id: cycle.cycle.id, category_id: c.category_id ?? 'none' } }" class="group block">
                <div class="grid grid-cols-[minmax(0,1fr)_auto_2.75rem] items-baseline gap-x-3 text-[13px]">
                  <span class="flex min-w-0 items-center gap-2 font-semibold group-hover:underline">
                    <span class="dot" :style="{ background: c.color ?? '#94a3b8' }" /><span class="truncate">{{ c.name }}</span>
                  </span>
                  <span class="num text-right">{{ fmtBase(c.base) }}</span>
                  <span class="num text-right text-xs text-muted">{{ cycle.totals.expense_base ? Math.round((c.base / cycle.totals.expense_base) * 100) : 0 }}%</span>
                </div>
                <div class="mt-1.5 h-1 rounded-full bg-ink/[0.05]">
                  <div class="h-full rounded-full" :style="{ width: `${(c.base / (cycle.by_category[0]?.base || 1)) * 100}%`, background: c.color ?? '#94a3b8' }" />
                </div>
              </RouterLink>
            </li>
          </ul>
          <EmptyState v-else compact icon="sparkle" title="Nothing spent yet" body="Your categories fill in as you log expenses.">
            <button class="btn-secondary" @click="ui.openQuickAdd(null, { kind: 'expense' })"><AppIcon name="plus" />Log an expense</button>
          </EmptyState>
        </section>

        <section class="card card-pad lg:col-span-8">
          <div class="mb-1 flex items-baseline justify-between">
            <h2 class="section-title">Recent</h2>
            <RouterLink to="/transactions" class="hit text-xs font-semibold text-muted hover:text-ink">View all →</RouterLink>
          </div>
          <TxList v-if="data.recent.length" :items="data.recent" actions />
          <EmptyState v-else compact icon="list" title="No transactions in this cycle yet" body="Log what you spend — it takes a few seconds.">
            <button class="btn-primary" @click="ui.openQuickAdd()"><AppIcon name="plus" />Add your first expense</button>
          </EmptyState>
        </section>
      </div>
    </template>

    <section v-else class="card card-pad">
      <EmptyState icon="calendar" title="No pay cycle yet" body="Record your first payday. Salary Flow logs it and splits it across your wallets the way you choose on the Payday page.">
        <RouterLink :to="{ name: 'rules', query: { payday: '1' } }" class="btn-primary">Record payday</RouterLink>
        <RouterLink to="/rules" class="btn-secondary">Review split first</RouterLink>
      </EmptyState>
      <div v-if="data.recent.length" class="mt-2 border-t border-line pt-2">
        <TxList :items="data.recent" actions />
      </div>
    </section>
  </div>
  <div v-else-if="loadError" class="card card-pad mx-auto mt-6 max-w-lg text-sm">
    <div class="flex items-start gap-3">
      <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-bad/10 text-bad-ink"><AppIcon name="alert" /></span>
      <p class="min-w-0 text-[15px] font-bold">Couldn't load your dashboard. Check your connection or Tailscale, then try again.</p>
    </div>
    <button class="btn-primary mt-4" @click="load">Try again</button>
  </div>
  <DashboardSkeleton v-else />
</template>
