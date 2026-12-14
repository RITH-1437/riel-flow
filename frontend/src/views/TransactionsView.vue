<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import SkeletonBlock from '@/components/SkeletonBlock.vue';
import SkeletonList from '@/components/SkeletonList.vue';
import TxList from '@/components/TxList.vue';
import { api, qs } from '@/lib/api';
import { shortDate } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Cycle, TxPage } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const route = useRoute();
const router = useRouter();

const PAGE = 50;
const KEYS = ['q', 'kind', 'account_id', 'category_id', 'cycle_id', 'from', 'to'] as const;
type Filters = Record<(typeof KEYS)[number], string>;
const f = reactive<Filters>(Object.fromEntries(KEYS.map((k) => [k, String(route.query[k] ?? '')])) as Filters);
const page = ref<TxPage | null>(null);
const loading = ref(true);
const offset = ref(0);
const cycles = ref<Cycle[]>([]);
api.get<Cycle[]>('/cycles').then((c) => (cycles.value = c), ui.fail);

const params = computed(() => ({ ...f, limit: PAGE, offset: offset.value }));

async function load() {
  loading.value = true;
  try {
    page.value = await api.get<TxPage>(`/transactions${qs(params.value)}`);
  } catch (e) {
    ui.fail(e);
  } finally {
    loading.value = false;
  }
}

let t: ReturnType<typeof setTimeout>;
watch(
  () => ({ ...f }),
  () => {
    offset.value = 0;
    router.replace({ query: Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
    clearTimeout(t);
    t = setTimeout(load, 200);
  },
);
watch([offset, () => ui.dataVersion], load, { immediate: true });

const active = computed(() => KEYS.some((k) => f[k]));
function clear() {
  for (const k of KEYS) f[k] = '';
}
const csvHref = computed(() => `/api/transactions.csv${qs({ ...f })}`);
</script>

<template>
  <div class="space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h1 class="text-xl font-semibold tracking-tight">Transactions</h1>
      <div class="flex gap-2">
        <a :href="csvHref" class="btn-ghost border border-slate-200">Export CSV</a>
        <button class="btn-primary" @click="ui.openQuickAdd()">+ Add</button>
      </div>
    </div>

    <div class="card grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-7">
      <input v-model="f.q" class="input col-span-2 md:col-span-4 lg:col-span-2" type="search" placeholder="Search notes, categories…" aria-label="Search" />
      <select v-model="f.kind" class="input" aria-label="Type">
        <option value="">All types</option>
        <option value="expense">Expenses</option>
        <option value="income">Income</option>
        <option value="transfer">Transfers</option>
      </select>
      <select v-model="f.account_id" class="input" aria-label="Account">
        <option value="">All accounts</option>
        <option v-for="a in ref$.accounts" :key="a.id" :value="String(a.id)">{{ a.name }}</option>
      </select>
      <select v-model="f.category_id" class="input" aria-label="Category">
        <option value="">All categories</option>
        <option value="none">Uncategorised</option>
        <option v-for="c in ref$.categories" :key="c.id" :value="String(c.id)">{{ c.name }}</option>
      </select>
      <select v-model="f.cycle_id" class="input" aria-label="Pay cycle">
        <option value="">Any cycle</option>
        <option v-for="c in cycles" :key="c.id" :value="String(c.id)">{{ shortDate(c.start_date) }} – {{ shortDate(c.end_date) }}</option>
      </select>
      <div class="col-span-2 flex items-center gap-1 md:col-span-2 lg:col-span-1">
        <button v-if="active" class="btn-ghost w-full" @click="clear">Clear</button>
      </div>
      <div class="col-span-2 grid grid-cols-2 gap-2 md:col-span-4 lg:col-span-7 lg:max-w-md">
        <label class="text-xs text-slate-500">From <input v-model="f.from" class="input mt-0.5" type="date" /></label>
        <label class="text-xs text-slate-500">To <input v-model="f.to" class="input mt-0.5" type="date" /></label>
      </div>
    </div>

    <div v-if="page" class="card">
      <div class="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
        <span><b class="text-slate-900 num">{{ page.count }}</b> transactions</span>
        <span>Income <b class="text-emerald-700 num">{{ ref$.money(page.totals.income, page.totals.base_currency) }}</b></span>
        <span>Expenses <b class="text-slate-900 num">{{ ref$.money(page.totals.expense, page.totals.base_currency) }}</b></span>
      </div>
      <SkeletonList v-if="loading" :rows="Math.min(Math.max(page.items.length, 4), 10)" />
      <TxList v-else :items="page.items" />
      <div v-if="page.count > PAGE" class="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-sm">
        <button class="btn-ghost" :disabled="offset === 0" @click="offset = Math.max(0, offset - PAGE)">← Newer</button>
        <span class="text-slate-500 num">{{ offset + 1 }}–{{ Math.min(offset + PAGE, page.count) }} of {{ page.count }}</span>
        <button class="btn-ghost" :disabled="offset + PAGE >= page.count" @click="offset += PAGE">Older →</button>
      </div>
    </div>
    <div v-else class="card">
      <div class="mb-3 flex gap-5"><SkeletonBlock class="h-4 w-28" /><SkeletonBlock class="h-4 w-32" /><SkeletonBlock class="h-4 w-32" /></div>
      <SkeletonList :rows="10" />
    </div>
  </div>
</template>
