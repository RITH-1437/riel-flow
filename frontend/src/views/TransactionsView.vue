<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppIcon from '@/components/AppIcon.vue';
import EmptyState from '@/components/EmptyState.vue';
import SkeletonBlock from '@/components/SkeletonBlock.vue';
import SkeletonList from '@/components/SkeletonList.vue';
import TxList from '@/components/TxList.vue';
import { api, qs } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Transaction, TxPage } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

const PAGE = 60;
const KEYS = ['q', 'kind', 'account_id', 'category_id', 'cycle_id', 'from', 'to'] as const;
type Filters = Record<(typeof KEYS)[number], string>;
const f = reactive<Filters>(Object.fromEntries(KEYS.map((k) => [k, String(route.query[k] ?? '')])) as Filters);
const items = ref<Transaction[]>([]);
const meta = ref<Omit<TxPage, 'items'> | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const loadError = ref(false);
const moreFilters = ref(!!(f.category_id || f.cycle_id || f.from || f.to));

/** Only the newest request may write results, so a slow older response can't overwrite newer filters. */
let reqSeq = 0;
async function load(append = false) {
  const id = ++reqSeq;
  const offset = append ? items.value.length : 0;
  append ? (loadingMore.value = true) : (loading.value = true);
  try {
    const page = await api.get<TxPage>(`/transactions${qs({ ...f, limit: PAGE, offset })}`);
    if (id !== reqSeq) return;
    items.value = append ? [...items.value, ...page.items] : page.items;
    const { items: _, ...rest } = page;
    meta.value = rest;
    loadError.value = false;
  } catch (e) {
    if (id !== reqSeq) return;
    if (append) ui.fail(e);
    else loadError.value = true;
  } finally {
    if (id === reqSeq) {
      loading.value = false;
      loadingMore.value = false;
    }
  }
}

// Links into this page while it's already open (e.g. the "current cycle" pill) change only the query.
watch(
  () => route.query,
  (q) => {
    for (const k of KEYS) {
      const v = String(q[k] ?? '');
      if (f[k] !== v) f[k] = v;
    }
    if (f.category_id || f.cycle_id || f.from || f.to) moreFilters.value = true;
  },
);

let t: ReturnType<typeof setTimeout>;
watch(
  () => ({ ...f }),
  () => {
    router.replace({ query: Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
    clearTimeout(t);
    t = setTimeout(() => load(), 180);
  },
);
watch(() => ui.dataVersion, () => load(), { immediate: true });

const active = computed(() => KEYS.some((k) => f[k]));
const extraActive = computed(() => [f.category_id, f.cycle_id, f.from, f.to].filter(Boolean).length);
function clear() {
  for (const k of KEYS) f[k] = '';
}
const csvHref = computed(() => `/api/transactions.csv${qs({ ...f })}`);
const types = [
  { value: '', label: 'All' },
  { value: 'expense', label: 'Expense' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'income', label: 'Income' },
];
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="text-[22px] font-bold tracking-tight">Activity</h1>
        <p class="mt-0.5 text-[13px] text-muted">Every expense, income and transfer. Tap a row to edit it.</p>
      </div>
      <a :href="csvHref" class="btn-secondary"><AppIcon name="download" />Export CSV</a>
    </div>

    <!-- filters -->
    <div class="card card-pad space-y-3">
      <div class="flex flex-col gap-3 md:flex-row md:items-center">
        <label class="relative min-w-0 flex-1">
          <span class="sr-only">Search</span>
          <AppIcon name="search" class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input v-model="f.q" class="input pl-9 max-sm:h-11" type="search" placeholder="Search notes, categories, wallets…" />
        </label>
        <div class="segmented grid grid-cols-4 md:inline-flex" role="radiogroup" aria-label="Type">
          <button v-for="ty in types" :key="ty.value" role="radio" class="seg max-sm:h-10" :aria-checked="f.kind === ty.value" @click="f.kind = ty.value">{{ ty.label }}</button>
        </div>
      </div>

      <div class="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]" role="group" aria-label="Wallet">
        <button class="pill h-8 shrink-0 px-3 text-xs max-sm:h-10" :class="!f.account_id ? '!border-ink bg-ink !text-white' : 'hover:border-line-strong'" @click="f.account_id = ''">All wallets</button>
        <button
          v-for="a in ref$.accounts"
          :key="a.id"
          class="pill h-8 shrink-0 px-3 text-xs max-sm:h-10"
          :class="f.account_id === String(a.id) ? '!border-ink bg-ink !text-white' : 'hover:border-line-strong'"
          @click="f.account_id = f.account_id === String(a.id) ? '' : String(a.id)"
        >
          <span class="dot" :style="{ background: a.color ?? '#94a3b8' }" />{{ a.name }}
        </button>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2">
        <button class="btn-ghost -ml-2 max-sm:h-10" :aria-expanded="moreFilters" @click="moreFilters = !moreFilters">
          <AppIcon name="filter" />More filters<span v-if="extraActive" class="num rounded-full bg-ink px-1.5 text-[10px] text-white">{{ extraActive }}</span>
          <AppIcon name="chevronDown" :size="14" :class="moreFilters ? 'rotate-180' : ''" class="transition-transform" />
        </button>
        <button v-if="active" class="btn-ghost max-sm:h-10" @click="clear"><AppIcon name="x" />Clear all</button>
      </div>
      <div v-if="moreFilters" class="grid grid-cols-2 gap-3 border-t border-line pt-3 md:grid-cols-4">
        <div>
          <label class="label" for="f-cat">Category</label>
          <select id="f-cat" v-model="f.category_id" class="input max-sm:h-11">
            <option value="">All categories</option>
            <option value="none">Uncategorised</option>
            <option v-for="c in ref$.categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
          </select>
        </div>
        <div>
          <label class="label" for="f-cycle">Pay cycle</label>
          <select id="f-cycle" v-model="f.cycle_id" class="input max-sm:h-11">
            <option value="">Any cycle</option>
            <option v-for="c in ref$.cycles" :key="c.id" :value="String(c.id)">{{ shortDate(c.start_date) }} – {{ shortDate(c.end_date) }}</option>
          </select>
        </div>
        <div>
          <label class="label" for="f-from">From</label>
          <input id="f-from" v-model="f.from" class="input num max-sm:h-11" type="date" />
        </div>
        <div>
          <label class="label" for="f-to">To</label>
          <input id="f-to" v-model="f.to" class="input num max-sm:h-11" type="date" />
        </div>
      </div>
    </div>

    <!-- totals strip -->
    <div v-if="loadError && !loading" />
    <div v-else-if="meta && !loading" class="flex flex-wrap gap-x-6 gap-y-1 px-1 text-[13px] text-muted">
      <span><b class="num text-ink">{{ meta.count }}</b> {{ meta.count === 1 ? 'transaction' : 'transactions' }}</span>
      <span>Income <b class="num text-good-ink">{{ ref$.money(meta.totals.income, meta.totals.base_currency) }}</b></span>
      <span>Spent <b class="num text-ink">{{ ref$.money(meta.totals.expense, meta.totals.base_currency) }}</b></span>
    </div>
    <div v-else class="flex gap-6 px-1"><SkeletonBlock class="h-4 w-28" /><SkeletonBlock class="h-4 w-32" /><SkeletonBlock class="h-4 w-28" /></div>

    <!-- ledger -->
    <div class="card px-4 pb-2 sm:px-5">
      <SkeletonList v-if="loading" :rows="10" class="pt-2" />
      <EmptyState v-else-if="loadError" icon="alert" title="Couldn't load transactions." body="Check your connection or Tailscale, then try again.">
        <button class="btn-primary" @click="load()">Try again</button>
      </EmptyState>
      <template v-else-if="items.length">
        <TxList :items="items" grouped actions />
        <div v-if="meta && items.length < meta.count" class="flex justify-center border-t border-line py-3">
          <button class="btn-secondary max-sm:h-11" :disabled="loadingMore" @click="load(true)">
            {{ loadingMore ? 'Loading…' : `Load more (${meta.count - items.length})` }}
          </button>
        </div>
      </template>
      <EmptyState v-else-if="active" icon="search" title="No matches" body="Nothing fits these filters. Try widening the dates or clearing a wallet.">
        <button class="btn-secondary" @click="clear">Clear filters</button>
      </EmptyState>
      <EmptyState v-else icon="list" title="No transactions yet" body="Every expense, income and transfer shows up here. Log what you spend, or record your salary when it arrives.">
        <button class="btn-primary" @click="ui.openQuickAdd()"><AppIcon name="plus" />Add expense</button>
        <RouterLink :to="{ name: 'rules', query: { payday: '1' } }" class="btn-secondary">Record payday</RouterLink>
      </EmptyState>
    </div>
  </div>
</template>
