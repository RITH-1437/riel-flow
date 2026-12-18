<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppIcon from '@/components/AppIcon.vue';
import BaseModal from '@/components/BaseModal.vue';
import { api } from '@/lib/api';
import { PALETTE } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Account, AccountKind, Category, Currency, Settings } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const route = useRoute();

// /settings#wallets etc.: on a cold start the page renders after the router tried to scroll, so do it here too.
onMounted(() => {
  if (route.hash) nextTick(() => document.querySelector(route.hash)?.scrollIntoView({ block: 'start' }));
});

/** One confirm dialog for destructive actions (styled like "Delete this payday?"). */
interface ConfirmDelete {
  title: string;
  body: string;
  confirmLabel: string;
  run: () => Promise<void>;
  archive?: () => Promise<void>;
}
const confirmDel = ref<ConfirmDelete | null>(null);
async function runConfirm(action: 'run' | 'archive') {
  const c = confirmDel.value!;
  confirmDel.value = null;
  await (action === 'archive' ? c.archive?.() : c.run());
}

async function refreshAll() {
  await ref$.load();
  ui.changed();
}

// ------------------------------------------------------------ pay cycle defaults + base currency
const s = reactive<Settings>({ ...ref$.settings! });
const dirty = computed(() =>
  (['base_currency', 'payday_day', 'payday_adjust', 'default_salary_amount', 'default_income_account_id'] as const).some(
    (k) => s[k] !== ref$.settings?.[k],
  ),
);
const paydayDayValid = computed(() => Number.isInteger(s.payday_day) && s.payday_day >= 1 && s.payday_day <= 31);
const savingSettings = ref(false);
async function saveSettings() {
  savingSettings.value = true;
  try {
    await api.put<Settings>('/settings', s);
    await refreshAll();
    Object.assign(s, ref$.settings);
    localStorage.setItem('sf:ob:settings', '1'); // getting-started step 1
    ui.toast('Settings saved');
  } catch (e) {
    ui.fail(e);
  } finally {
    savingSettings.value = false;
  }
}

// ------------------------------------------------------------ currencies
const rates = reactive<Record<string, string>>({});
// Re-sync the rate inputs when currencies reload, so a stale value from an old base can never be
// submitted. Only inputs whose server rate changed (or all, after a base change) are overwritten;
// unsaved typing in other rows survives unrelated reloads.
let syncedRates: Record<string, number> = {};
let syncedBase = '';
watch(
  () => [ref$.currencies, ref$.base] as const,
  ([cs, base]) => {
    const baseChanged = base !== syncedBase;
    for (const k of Object.keys(rates)) if (!cs.some((c) => c.code === k)) delete rates[k];
    for (const c of cs)
      if (baseChanged || !(c.code in rates) || syncedRates[c.code] !== c.per_base) rates[c.code] = String(c.per_base);
    syncedRates = Object.fromEntries(cs.map((c) => [c.code, c.per_base]));
    syncedBase = base;
  },
  { immediate: true },
);
const newCur = ref<Currency | null>(null);
async function saveRate(c: Currency) {
  try {
    await api.put(`/currencies/${c.code}`, { per_base: Number(rates[c.code]) });
    await refreshAll();
    ui.toast(`Rate updated · ${ref$.rateLabel(c.code)}`);
  } catch (e) {
    ui.fail(e);
  }
}
async function addCurrency() {
  try {
    await api.post('/currencies', newCur.value);
    const code = newCur.value!.code.toUpperCase();
    newCur.value = null;
    await refreshAll();
    ui.toast(`${code} added`);
  } catch (e) {
    ui.fail(e);
  }
}
function askDeleteCurrency(c: Currency) {
  confirmDel.value = {
    title: `Remove ${c.code}?`,
    body: `${c.name} will be removed from the app. This only works if no wallet or rule uses it, and it can't be undone.`,
    confirmLabel: `Remove ${c.code}`,
    run: () => deleteCurrency(c),
  };
}
async function deleteCurrency(c: Currency) {
  try {
    await api.del(`/currencies/${c.code}`);
    await refreshAll();
    ui.toast(`${c.code} removed`);
  } catch (e) {
    ui.fail(e);
  }
}

// ------------------------------------------------------------ wallets
const KINDS: AccountKind[] = ['bank', 'cash', 'wallet', 'savings', 'investment'];
type AccountForm = Pick<Account, 'name' | 'currency' | 'kind' | 'opening_balance' | 'color' | 'sort_order'> & { id?: number; archived: boolean };
const acctForm = ref<AccountForm | null>(null);
function editAccount(a?: Account) {
  acctForm.value = a
    ? { id: a.id, name: a.name, currency: a.currency, kind: a.kind, opening_balance: a.opening_balance, color: a.color, sort_order: a.sort_order, archived: !!a.archived }
    : { name: '', currency: ref$.base, kind: 'wallet', opening_balance: 0, color: PALETTE[ref$.accounts.length % PALETTE.length], sort_order: ref$.accounts.length, archived: false };
}
async function saveAccount() {
  const f = acctForm.value!;
  try {
    if (f.id) await api.put(`/accounts/${f.id}`, f);
    else await api.post('/accounts', f);
    acctForm.value = null;
    await refreshAll();
    ui.toast(f.id ? 'Wallet updated' : 'Wallet added');
  } catch (e) {
    ui.fail(e);
  }
}
async function toggleArchived(a: Account) {
  const next = !a.archived;
  a.archived = next ? 1 : 0; // optimistic
  try {
    await api.put(`/accounts/${a.id}`, { archived: next });
    await refreshAll();
    ui.toast(next ? `${a.name} archived` : `${a.name} is active again`, 'ok', {
      label: 'Undo',
      run: async () => {
        await api.put(`/accounts/${a.id}`, { archived: !next });
        await refreshAll();
      },
    });
  } catch (e) {
    a.archived = next ? 0 : 1;
    ui.fail(e);
  }
}
function askDeleteAccount() {
  const f = acctForm.value!;
  const a = ref$.account(f.id);
  acctForm.value = null;
  confirmDel.value = {
    title: `Delete "${f.name}"?`,
    body: `This removes the wallet permanently and can't be undone. Wallets with transactions or rules can't be deleted — archive them instead to hide them while keeping their history.`,
    confirmLabel: 'Delete wallet',
    run: () => deleteAccount(f),
    archive: a && !a.archived ? () => toggleArchived(a) : undefined,
  };
}
async function deleteAccount(f: AccountForm) {
  try {
    await api.del(`/accounts/${f.id}`);
    await refreshAll();
    ui.toast('Wallet deleted');
  } catch (e) {
    ui.fail(e);
  }
}

// ------------------------------------------------------------ categories
const catForm = ref<Partial<Category> | null>(null);
async function saveCategory() {
  const f = catForm.value!;
  try {
    if (f.id) await api.put(`/categories/${f.id}`, f);
    else await api.post('/categories', f);
    catForm.value = null;
    await refreshAll();
    ui.toast('Category saved');
  } catch (e) {
    ui.fail(e);
  }
}
function askDeleteCategory() {
  const f = catForm.value!;
  catForm.value = null;
  confirmDel.value = {
    title: `Delete "${f.name}"?`,
    body: `Its past transactions will become Uncategorised. This can't be undone.`,
    confirmLabel: 'Delete category',
    run: () => deleteCategory(f),
  };
}
async function deleteCategory(f: Partial<Category>) {
  try {
    await api.del(`/categories/${f.id}`);
    await refreshAll();
    ui.toast(`"${f.name}" deleted — its transactions are now uncategorised`);
  } catch (e) {
    ui.fail(e);
  }
}

// ------------------------------------------------------------ backup
function ago(iso: string | null | undefined) {
  if (!iso) return null;
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}
const lastBackup = computed(() => ref$.settings?.last_backup_at ?? null);
const backupStale = computed(() => !lastBackup.value || Date.now() - Date.parse(lastBackup.value) > 7 * 86_400_000);
const downloading = ref<'sqlite' | 'json' | null>(null);

async function download(kind: 'sqlite' | 'json') {
  downloading.value = kind;
  try {
    const res = await fetch(`/api/backup/${kind}`);
    if (!res.ok) throw new Error(`Backup failed (${res.status})`);
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `finance.${kind === 'sqlite' ? 'db' : 'json'}`;
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    await ref$.reloadSettings();
    ui.toast(`Saved ${name} · ${(blob.size / 1024).toFixed(0)} KB`);
  } catch (e) {
    ui.fail(e);
  } finally {
    downloading.value = null;
  }
}

interface ImportPreview {
  file: string;
  exported_at: string | null;
  counts: Record<string, number>;
  json: unknown;
}
const importPreview = ref<ImportPreview | null>(null);
const restoring = ref(false);
async function pickRestore(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const json = JSON.parse(await file.text());
    if (json?.app !== 'salary-flow' || typeof json.data !== 'object') throw new Error('That file is not a Salary Flow JSON export.');
    const counts = Object.fromEntries(Object.entries(json.data as Record<string, unknown[]>).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
    importPreview.value = { file: file.name, exported_at: json.exported_at ?? null, counts, json };
  } catch (err) {
    ui.fail(err instanceof SyntaxError ? new Error('Could not read that file — is it valid JSON?') : err);
  }
}
async function confirmRestore() {
  restoring.value = true;
  try {
    const r = await api.post<{ restored: Record<string, number> }>('/backup/restore', importPreview.value!.json);
    importPreview.value = null;
    await refreshAll();
    Object.assign(s, ref$.settings);
    ui.toast(`Restored ${r.restored.transactions ?? 0} transactions`);
  } catch (e) {
    ui.fail(e);
  } finally {
    restoring.value = false;
  }
}
// ---- clear all transactions (typed confirmation; the server snapshots the database first)
const clearOpen = ref(false);
const clearText = ref('');
const clearing = ref(false);
function openClear() {
  clearText.value = '';
  clearOpen.value = true;
}
async function confirmClear() {
  clearing.value = true;
  try {
    const r = await api.post<{ transactions: number; cycles: number; backup: string | null }>('/transactions/clear', { confirm: clearText.value.trim() });
    clearOpen.value = false;
    await refreshAll();
    ui.toast(r.backup ? `Cleared ${r.transactions} transactions · copy saved first` : 'Nothing to clear');
  } catch (e) {
    ui.fail(e);
  } finally {
    clearing.value = false;
  }
}

const PRETTY: Record<string, string> = {
  accounts: 'Wallets',
  transactions: 'Transactions',
  cycles: 'Pay cycles',
  allocation_rules: 'Rules',
  categories: 'Categories',
  currencies: 'Currencies',
};
</script>

<template>
  <div class="space-y-5">
    <div>
      <h1 class="text-[22px] font-bold tracking-tight">Settings</h1>
      <p class="mt-0.5 text-[13px] text-muted">Your wallets, categories, payday date and exchange rate.</p>
    </div>

    <!-- ============================== currency -->
    <section class="card grid grid-cols-1 gap-x-8 gap-y-4 p-5 sm:p-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div>
        <h2 class="section-title">Currency &amp; exchange rate</h2>
        <p class="hint">Totals, budgets and the flow chart are shown in your main currency. The rate converts between wallets.</p>
      </div>
      <div class="space-y-4">
        <div class="max-w-xs">
          <label class="label" for="s-base">Main currency (for totals)</label>
          <select id="s-base" v-model="s.base_currency" class="input max-sm:h-11">
            <option v-for="c in ref$.currencies" :key="c.code" :value="c.code">{{ c.code }} — {{ c.name }}</option>
          </select>
        </div>
        <div class="divide-y divide-line rounded-xl border border-line">
          <div v-for="c in ref$.currencies" :key="c.code" class="flex flex-wrap items-center gap-3 px-3.5 py-3">
            <div class="w-full shrink-0 sm:w-32">
              <p class="text-[13px] font-semibold">{{ c.code }} <span class="font-normal text-muted">{{ c.symbol }}</span></p>
              <p class="truncate text-xs text-muted">{{ c.name }}</p>
            </div>
            <p v-if="c.code === ref$.base" class="pill">Main currency</p>
            <form v-else class="flex min-w-0 flex-1 items-center gap-2" @submit.prevent="saveRate(c)">
              <span class="num shrink-0 text-xs text-muted">1 {{ ref$.base }} =</span>
              <input v-model="rates[c.code]" class="input num max-w-36 min-w-24 flex-1 max-sm:h-11" type="number" inputmode="decimal" min="0" step="any" :aria-label="`${c.code} per ${ref$.base}`" />
              <span class="num shrink-0 text-xs text-muted">{{ c.code }}</span>
              <button class="btn-secondary h-8 shrink-0 max-sm:h-11" type="submit" :disabled="Number(rates[c.code]) === c.per_base || !(Number(rates[c.code]) > 0)">Update</button>
              <button class="btn-icon ml-auto shrink-0 hover:!text-bad-ink" type="button" :aria-label="`Remove ${c.code}`" @click="askDeleteCurrency(c)"><AppIcon name="trash" :size="15" /></button>
            </form>
          </div>
        </div>
        <button class="btn-ghost -ml-2" @click="newCur = { code: '', name: '', symbol: '', decimals: 2, per_base: 1 }"><AppIcon name="plus" />Add currency</button>
      </div>
    </section>

    <!-- ============================== wallets -->
    <section id="wallets" class="card scroll-mt-20 grid grid-cols-1 gap-x-8 gap-y-4 p-5 sm:p-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div>
        <h2 class="section-title">Wallets &amp; accounts</h2>
        <p class="hint">Bank accounts, cash and savings pots. Archive a wallet to hide it from pickers while keeping its history.</p>
        <button class="btn-secondary mt-3" @click="editAccount()"><AppIcon name="plus" />Add wallet</button>
      </div>
      <p v-if="!ref$.accounts.length" class="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-[13px] text-muted">
        No wallets yet — add the bank account your salary goes into first.
      </p>
      <ul v-else class="divide-y divide-line rounded-xl border border-line">
        <li v-for="a in ref$.accounts" :key="a.id" class="flex items-center gap-3 px-3.5 py-2.5" :class="a.archived ? 'bg-canvas/60' : ''">
          <span class="dot !h-2.5 !w-2.5" :style="{ background: a.color ?? '#94a3b8' }" />
          <button class="min-w-0 flex-1 text-left" @click="editAccount(a)">
            <span class="block truncate text-[13px] font-semibold" :class="a.archived ? 'text-muted' : ''">{{ a.name }}</span>
            <span class="block text-xs text-muted capitalize">{{ a.kind }} · <span class="num">{{ a.currency }}</span></span>
          </button>
          <span class="num hidden shrink-0 text-[13px] sm:block" :class="a.archived ? 'text-muted' : ''">{{ ref$.money(a.balance, a.currency) }}</span>
          <label class="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
            <span class="sr-only">Active</span>
            <button
              type="button"
              role="switch"
              :aria-checked="!a.archived"
              :aria-label="`${a.name} active`"
              :title="a.archived ? 'Archived — click to reactivate' : 'Active — click to archive'"
              class="hit relative h-5 w-9 shrink-0 rounded-full transition-colors"
              :class="!a.archived ? 'bg-good' : 'bg-ink/15'"
              @click="toggleArchived(a)"
            >
              <span class="absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform" :class="!a.archived ? 'translate-x-4' : ''" />
            </button>
          </label>
          <button class="btn-icon shrink-0" :aria-label="`Edit ${a.name}`" @click="editAccount(a)"><AppIcon name="edit" :size="15" /></button>
        </li>
      </ul>
    </section>

    <!-- ============================== pay cycle -->
    <section id="pay-cycle" class="card scroll-mt-20 grid grid-cols-1 gap-x-8 gap-y-4 p-5 sm:p-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div>
        <h2 class="section-title">Pay cycle defaults</h2>
        <p class="hint">A cycle runs from one payday to the day before the next. These values pre-fill the payday screen.</p>
      </div>
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label class="label" for="s-day">Payday (day of month)</label>
          <input id="s-day" v-model.number="s.payday_day" class="input num max-sm:h-11" type="number" inputmode="numeric" min="1" max="31" required />
          <p v-if="!paydayDayValid" class="mt-1 text-xs font-semibold text-bad-ink">Enter a day from 1 to 31.</p>
          <p v-else class="hint">Short months use their last day.</p>
        </div>
        <div>
          <label class="label" for="s-adj">When payday falls on a weekend</label>
          <select id="s-adj" v-model="s.payday_adjust" class="input max-sm:h-11">
            <option value="previous_business_day">Paid the Friday before</option>
            <option value="next_business_day">Paid the Monday after</option>
            <option value="none">Paid on the day</option>
          </select>
        </div>
        <div>
          <label class="label" for="s-sal">Usual net salary</label>
          <input id="s-sal" v-model.number="s.default_salary_amount" class="input num max-sm:h-11" type="number" inputmode="decimal" min="0" step="any" />
        </div>
        <div>
          <label class="label" for="s-inc">Salary paid into</label>
          <select id="s-inc" v-model="s.default_income_account_id" class="input max-sm:h-11">
            <option :value="null">—</option>
            <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
        </div>
      </div>
    </section>

    <!-- ============================== categories -->
    <section class="card grid grid-cols-1 gap-x-8 gap-y-4 p-5 sm:p-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div>
        <h2 class="section-title">Categories</h2>
        <p class="hint">Used for expense and income tags, the flow chart and spending breakdowns.</p>
        <button class="btn-secondary mt-3" @click="catForm = { name: '', kind: 'expense', color: PALETTE[ref$.categories.length % PALETTE.length] }"><AppIcon name="plus" />Add category</button>
      </div>
      <div class="space-y-4">
        <div v-for="kind in ['expense', 'income'] as const" :key="kind">
          <p class="eyebrow mb-2">{{ kind }}</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="c in ref$.categories.filter((x) => x.kind === kind)"
              :key="c.id"
              class="inline-flex h-8 items-center gap-1.5 rounded-full border border-line-strong px-3 text-xs font-semibold text-ink-2 hover:border-ink/40 max-sm:h-11"
              @click="catForm = { ...c }"
            >
              <span class="dot" :style="{ background: c.color ?? '#94a3b8' }" />{{ c.name }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- ============================== backup -->
    <section class="card grid grid-cols-1 gap-x-8 gap-y-4 p-5 sm:p-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <div>
        <h2 class="section-title">Backup &amp; restore</h2>
        <p class="hint">Everything is stored locally in <code class="num text-xs">data/finance.db</code> on your server. Downloads are consistent snapshots, safe while the app is running.</p>
      </div>
      <div class="space-y-4">
        <div class="flex items-center gap-3 rounded-xl px-3.5 py-3" :class="backupStale ? 'bg-warn/10' : 'bg-good/10'">
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" :class="backupStale ? 'bg-warn/20 text-warn-ink' : 'bg-good/20 text-good-ink'">
            <AppIcon :name="backupStale ? 'alert' : 'check'" />
          </span>
          <div class="min-w-0 text-[13px]">
            <p class="font-semibold" :class="backupStale ? 'text-warn-ink' : 'text-good-ink'">
              <template v-if="lastBackup">Last backup {{ ago(lastBackup) }}</template>
              <template v-else>No backup yet</template>
            </p>
            <p class="num truncate text-xs text-muted">
              <template v-if="lastBackup">{{ new Date(lastBackup).toLocaleString() }} · {{ ref$.settings?.last_backup_kind === 'sqlite' ? '.db file' : 'JSON' }}</template>
              <template v-else>Download one now and keep it off this machine.</template>
            </p>
          </div>
        </div>

        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button class="btn-primary h-11 justify-start px-4" :disabled="!!downloading" @click="download('sqlite')">
            <AppIcon name="download" />{{ downloading === 'sqlite' ? 'Preparing…' : 'Download database (.db)' }}
          </button>
          <button class="btn-secondary h-11 justify-start px-4" :disabled="!!downloading" @click="download('json')">
            <AppIcon name="download" />{{ downloading === 'json' ? 'Preparing…' : 'Export JSON' }}
          </button>
          <a href="/api/transactions.csv" class="btn-secondary h-11 justify-start px-4"><AppIcon name="list" />Transactions CSV</a>
          <label class="btn-secondary h-11 cursor-pointer justify-start px-4">
            <AppIcon name="upload" />Import JSON…
            <input type="file" accept="application/json,.json" class="sr-only" @change="pickRestore" />
          </label>
        </div>
        <p v-if="ref$.settings?.last_restore_at" class="num text-xs text-muted">Last restore {{ ago(ref$.settings.last_restore_at) }}</p>

        <div class="flex flex-col gap-3 rounded-xl border border-bad/25 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="min-w-0 text-[13px]">
            <p class="font-semibold text-bad-ink">Start fresh</p>
            <p class="text-xs text-muted">Delete every transaction and pay cycle. Wallets, categories and payday rules stay.</p>
          </div>
          <button class="btn shrink-0 border border-bad/30 bg-surface text-bad-ink hover:bg-bad/8 max-sm:h-11" @click="openClear">
            <AppIcon name="trash" />Clear all transactions
          </button>
        </div>
      </div>
    </section>

    <!-- sticky save bar for settings form fields -->
    <Transition enter-from-class="translate-y-4 opacity-0" enter-active-class="transition" leave-to-class="translate-y-4 opacity-0" leave-active-class="transition">
      <div v-if="dirty" class="fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 md:bottom-6">
        <div class="flex items-center gap-3 rounded-2xl bg-ink py-2 pr-2 pl-4 text-[13px] font-semibold text-white shadow-pop">
          Unsaved changes
          <button class="btn h-9 text-white/70 hover:text-white" @click="Object.assign(s, ref$.settings)">Discard</button>
          <button class="btn-accent" :disabled="savingSettings || !paydayDayValid" @click="saveSettings">{{ savingSettings ? 'Saving…' : 'Save' }}</button>
        </div>
      </div>
    </Transition>

    <!-- restore preview -->
    <BaseModal v-if="importPreview" title="Restore from backup?" subtitle="This replaces ALL current data." @close="importPreview = null">
      <div class="space-y-4 text-[13px]">
        <div class="rounded-xl bg-canvas p-3.5">
          <p class="truncate font-semibold">{{ importPreview.file }}</p>
          <p v-if="importPreview.exported_at" class="num text-xs text-muted">Exported {{ new Date(importPreview.exported_at).toLocaleString() }}</p>
          <dl class="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
            <template v-for="(label, key) in PRETTY" :key="key">
              <dt class="text-muted">{{ label }}</dt>
              <dd class="num text-right font-semibold">{{ importPreview.counts[key] ?? 0 }}</dd>
            </template>
          </dl>
        </div>
        <p class="flex gap-2 rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn-ink">
          <AppIcon name="alert" class="mt-px" />Download a backup of your current data first if you might need it.
        </p>
        <div class="flex flex-wrap justify-end gap-2">
          <button class="btn-secondary" :disabled="!!downloading" @click="download('sqlite')"><AppIcon name="download" />Back up current first</button>
          <button class="btn bg-bad text-white hover:bg-bad-ink" :disabled="restoring" @click="confirmRestore">{{ restoring ? 'Restoring…' : 'Replace my data' }}</button>
        </div>
      </div>
    </BaseModal>

    <!-- wallet editor -->
    <BaseModal v-if="acctForm" :title="acctForm.id ? 'Edit wallet' : 'New wallet'" @close="acctForm = null">
      <form class="grid grid-cols-2 gap-4" @submit.prevent="saveAccount">
        <div class="col-span-2">
          <label class="label" for="a-name">Name</label>
          <input id="a-name" v-model="acctForm.name" class="input" required maxlength="60" placeholder="e.g. ABA Payroll" />
        </div>
        <div>
          <label class="label" for="a-kind">Type</label>
          <select id="a-kind" v-model="acctForm.kind" class="input capitalize">
            <option v-for="k in KINDS" :key="k" :value="k">{{ k }}</option>
          </select>
        </div>
        <div>
          <label class="label" for="a-cur">Currency</label>
          <select id="a-cur" v-model="acctForm.currency" class="input">
            <option v-for="c in ref$.currencies" :key="c.code" :value="c.code">{{ c.code }}</option>
          </select>
        </div>
        <div class="col-span-2">
          <label class="label" for="a-open">Opening balance</label>
          <input id="a-open" v-model.number="acctForm.opening_balance" class="input num" type="number" inputmode="decimal" step="any" />
          <p class="hint">What the wallet held before you started tracking.</p>
        </div>
        <div class="col-span-2">
          <span class="label">Colour</span>
          <div class="flex flex-wrap gap-2">
            <button v-for="c in PALETTE" :key="c" type="button" class="h-8 w-8 rounded-full ring-offset-2 transition max-sm:h-11 max-sm:w-11" :class="acctForm.color === c ? 'ring-2 ring-ink' : 'hover:scale-110'" :style="{ background: c }" :aria-label="`Colour ${c}`" @click="acctForm.color = c" />
          </div>
        </div>
        <div class="col-span-2 flex justify-between border-t border-line pt-4">
          <button v-if="acctForm.id" type="button" class="btn-danger -ml-2" @click="askDeleteAccount"><AppIcon name="trash" />Delete</button>
          <span v-else />
          <button type="submit" class="btn-primary">Save wallet</button>
        </div>
      </form>
    </BaseModal>

    <!-- category editor -->
    <BaseModal v-if="catForm" :title="catForm.id ? 'Edit category' : 'New category'" @close="catForm = null">
      <form class="space-y-4" @submit.prevent="saveCategory">
        <div>
          <label class="label" for="c-name">Name</label>
          <input id="c-name" v-model="catForm.name" class="input" required maxlength="60" />
        </div>
        <div class="segmented grid w-full grid-cols-2" role="radiogroup" aria-label="Kind">
          <button v-for="k in ['expense', 'income'] as const" :key="k" type="button" role="radio" class="seg capitalize" :aria-checked="catForm.kind === k" @click="catForm.kind = k">{{ k }}</button>
        </div>
        <div>
          <span class="label">Colour</span>
          <div class="flex flex-wrap gap-2">
            <button v-for="c in PALETTE" :key="c" type="button" class="h-8 w-8 rounded-full ring-offset-2 transition max-sm:h-11 max-sm:w-11" :class="catForm.color === c ? 'ring-2 ring-ink' : 'hover:scale-110'" :style="{ background: c }" :aria-label="`Colour ${c}`" @click="catForm.color = c" />
          </div>
        </div>
        <div class="flex justify-between border-t border-line pt-4">
          <button v-if="catForm.id" type="button" class="btn-danger -ml-2" @click="askDeleteCategory"><AppIcon name="trash" />Delete</button>
          <span v-else />
          <button type="submit" class="btn-primary">Save category</button>
        </div>
      </form>
    </BaseModal>

    <!-- confirm delete (category / currency / wallet) -->
    <BaseModal v-if="clearOpen" title="Clear all transactions?" @close="clearOpen = false">
      <form @submit.prevent="clearText.trim() === 'DELETE' && !clearing && confirmClear()">
        <p class="text-[13px] text-ink-2">
          This deletes <b>every expense, income and transfer</b> and all <b>pay cycles</b>, so every wallet goes back to its opening balance.
          Wallets, categories, payday rules and settings are kept.
        </p>
        <p class="mt-2 text-[13px] text-ink-2">A copy of your database is saved in <code class="num text-xs">data/backups/</code> first, so you can get it back.</p>
        <label class="label mt-4" for="clear-confirm">Type <b class="num">DELETE</b> to confirm</label>
        <input id="clear-confirm" v-model="clearText" class="input num" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="DELETE" />
        <div class="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" class="btn-ghost max-sm:h-11" @click="clearOpen = false">Cancel</button>
          <button type="submit" class="btn max-sm:h-11 bg-bad text-white hover:bg-bad-ink" :disabled="clearText.trim() !== 'DELETE' || clearing">
            {{ clearing ? 'Clearing…' : 'Clear everything' }}
          </button>
        </div>
      </form>
    </BaseModal>

    <BaseModal v-if="confirmDel" :title="confirmDel.title" @close="confirmDel = null">
      <p class="text-[13px] text-ink-2">{{ confirmDel.body }}</p>
      <div class="mt-5 flex flex-wrap justify-end gap-2">
        <button class="btn-ghost max-sm:h-11" @click="confirmDel = null">Cancel</button>
        <button v-if="confirmDel.archive" class="btn-secondary max-sm:h-11" @click="runConfirm('archive')">Archive instead</button>
        <button class="btn max-sm:h-11 bg-bad text-white hover:bg-bad-ink" @click="runConfirm('run')">{{ confirmDel.confirmLabel }}</button>
      </div>
    </BaseModal>

    <!-- add currency -->
    <BaseModal v-if="newCur" title="Add currency" @close="newCur = null">
      <form class="grid grid-cols-2 gap-4" @submit.prevent="addCurrency">
        <div>
          <label class="label" for="n-code">Code</label>
          <input id="n-code" v-model="newCur.code" class="input num uppercase" required maxlength="6" placeholder="THB" />
        </div>
        <div>
          <label class="label" for="n-sym">Symbol</label>
          <input id="n-sym" v-model="newCur.symbol" class="input" required maxlength="6" placeholder="฿" />
        </div>
        <div class="col-span-2">
          <label class="label" for="n-name">Name</label>
          <input id="n-name" v-model="newCur.name" class="input" required maxlength="60" placeholder="Thai Baht" />
        </div>
        <div>
          <label class="label" for="n-dec">Decimal places (riel = 0, dollar = 2)</label>
          <input id="n-dec" v-model.number="newCur.decimals" class="input num" type="number" inputmode="numeric" min="0" max="4" />
        </div>
        <div>
          <label class="label" for="n-rate">How many per 1 {{ ref$.base }} (e.g. 4100 for riel)</label>
          <input id="n-rate" v-model.number="newCur.per_base" class="input num" type="number" inputmode="decimal" min="0" step="any" required />
        </div>
        <div class="col-span-2 flex justify-end border-t border-line pt-4"><button type="submit" class="btn-primary">Add currency</button></div>
      </form>
    </BaseModal>
  </div>
</template>
