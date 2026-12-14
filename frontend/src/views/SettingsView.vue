<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import BaseModal from '@/components/BaseModal.vue';
import { api } from '@/lib/api';
import { PALETTE } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Account, AccountKind, Category, Currency, Settings } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();

// ------------------------------------------------------------ general
const s = reactive<Settings>({ ...ref$.settings! });
async function saveSettings() {
  try {
    ref$.settings = await api.put<Settings>('/settings', s);
    await ref$.load();
    ui.changed();
    ui.toast('Settings saved');
  } catch (e) {
    ui.fail(e);
  }
}

// ------------------------------------------------------------ currencies
const rates = reactive<Record<string, string>>(Object.fromEntries(ref$.currencies.map((c) => [c.code, String(c.per_base)])));
const newCur = ref<Currency | null>(null);
async function saveRate(c: Currency) {
  try {
    await api.put(`/currencies/${c.code}`, { per_base: Number(rates[c.code]) });
    await ref$.load();
    ui.changed();
    ui.toast(`${c.code} rate updated`);
  } catch (e) {
    ui.fail(e);
  }
}
async function addCurrency() {
  try {
    await api.post('/currencies', newCur.value);
    await ref$.load();
    rates[newCur.value!.code.toUpperCase()] = String(newCur.value!.per_base);
    newCur.value = null;
  } catch (e) {
    ui.fail(e);
  }
}
async function deleteCurrency(c: Currency) {
  if (!confirm(`Delete ${c.code}?`)) return;
  try {
    await api.del(`/currencies/${c.code}`);
    await ref$.load();
  } catch (e) {
    ui.fail(e);
  }
}

// ------------------------------------------------------------ accounts
const KINDS: AccountKind[] = ['bank', 'cash', 'wallet', 'savings', 'investment'];
type AccountForm = Pick<Account, 'name' | 'currency' | 'kind' | 'opening_balance' | 'color' | 'sort_order'> & { id?: number; archived: boolean };
const acctForm = ref<AccountForm | null>(null);
function editAccount(a?: Account) {
  acctForm.value = a
    ? { id: a.id, name: a.name, currency: a.currency, kind: a.kind, opening_balance: a.opening_balance, color: a.color, sort_order: a.sort_order, archived: !!a.archived }
    : { name: '', currency: ref$.base, kind: 'bank', opening_balance: 0, color: PALETTE[ref$.accounts.length % PALETTE.length], sort_order: ref$.accounts.length, archived: false };
}
async function saveAccount() {
  const f = acctForm.value!;
  try {
    if (f.id) await api.put(`/accounts/${f.id}`, f);
    else await api.post('/accounts', f);
    await ref$.load();
    ui.changed();
    acctForm.value = null;
  } catch (e) {
    ui.fail(e);
  }
}
async function deleteAccount() {
  const f = acctForm.value!;
  if (!confirm(`Delete account "${f.name}"? Accounts with transactions can only be archived.`)) return;
  try {
    await api.del(`/accounts/${f.id}`);
    await ref$.load();
    ui.changed();
    acctForm.value = null;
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
    await ref$.load();
    ui.changed();
    catForm.value = null;
  } catch (e) {
    ui.fail(e);
  }
}
async function deleteCategory() {
  const f = catForm.value!;
  if (!confirm(`Delete category "${f.name}"? Transactions using it become uncategorised.`)) return;
  try {
    await api.del(`/categories/${f.id}`);
    await ref$.load();
    ui.changed();
    catForm.value = null;
  } catch (e) {
    ui.fail(e);
  }
}

// ------------------------------------------------------------ backup
const restoring = ref(false);
async function restore(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!file) return;
  if (!confirm(`Replace ALL current data with "${file.name}"? Download a backup first if unsure.`)) return;
  restoring.value = true;
  try {
    const json = JSON.parse(await file.text());
    await api.post('/backup/restore', json);
    await ref$.load();
    ui.changed();
    ui.toast('Backup restored');
  } catch (err) {
    ui.fail(err);
  } finally {
    restoring.value = false;
  }
}

const baseCur = computed(() => ref$.currencyMap.get(ref$.base));
</script>

<template>
  <div class="space-y-5">
    <h1 class="text-xl font-semibold tracking-tight">Settings</h1>

    <div class="grid gap-5 lg:grid-cols-2">
      <!-- General -->
      <section class="card">
        <h2 class="card-title mb-3">Payday &amp; defaults</h2>
        <form class="grid grid-cols-2 gap-3" @submit.prevent="saveSettings">
          <div>
            <label class="label" for="s-day">Payday (day of month)</label>
            <input id="s-day" v-model.number="s.payday_day" class="input" type="number" min="1" max="31" required />
          </div>
          <div>
            <label class="label" for="s-adj">If it falls on a weekend</label>
            <select id="s-adj" v-model="s.payday_adjust" class="input">
              <option value="previous_business_day">Paid the Friday before</option>
              <option value="next_business_day">Paid the Monday after</option>
              <option value="none">No change</option>
            </select>
          </div>
          <div>
            <label class="label" for="s-sal">Usual net salary</label>
            <input id="s-sal" v-model.number="s.default_salary_amount" class="input num" type="number" min="0" step="any" />
          </div>
          <div>
            <label class="label" for="s-inc">Salary paid into</label>
            <select id="s-inc" v-model="s.default_income_account_id" class="input">
              <option :value="null">—</option>
              <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select>
          </div>
          <div class="col-span-2">
            <label class="label" for="s-base">Reporting (base) currency</label>
            <select id="s-base" v-model="s.base_currency" class="input">
              <option v-for="c in ref$.currencies" :key="c.code" :value="c.code">{{ c.code }} — {{ c.name }}</option>
            </select>
            <p class="mt-1 text-xs text-slate-500">Totals, the flow chart and budgets are converted into this currency.</p>
          </div>
          <div class="col-span-2 flex justify-end"><button class="btn-primary" type="submit">Save</button></div>
        </form>
      </section>

      <!-- Currencies -->
      <section class="card">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="card-title">Currencies &amp; exchange rates</h2>
          <button class="btn-ghost text-xs" @click="newCur = { code: '', name: '', symbol: '', decimals: 2, per_base: 1 }">+ Add</button>
        </div>
        <ul class="divide-y divide-slate-100">
          <li v-for="c in ref$.currencies" :key="c.code" class="flex items-center gap-3 py-2">
            <div class="w-28 shrink-0">
              <div class="text-sm font-medium">{{ c.code }} <span class="text-slate-400">{{ c.symbol }}</span></div>
              <div class="truncate text-xs text-slate-500">{{ c.name }}</div>
            </div>
            <template v-if="c.code === ref$.base">
              <span class="text-xs text-slate-500">Base currency</span>
            </template>
            <form v-else class="flex flex-1 items-center gap-2" @submit.prevent="saveRate(c)">
              <span class="shrink-0 text-xs text-slate-500">1 {{ baseCur?.code }} =</span>
              <input v-model="rates[c.code]" class="input num" type="number" min="0" step="any" :aria-label="`${c.code} per ${ref$.base}`" />
              <span class="shrink-0 text-xs text-slate-500">{{ c.code }}</span>
              <button class="btn-ghost shrink-0 px-2 text-xs" type="submit" :disabled="Number(rates[c.code]) === c.per_base">Save</button>
              <button class="btn-danger shrink-0 px-2 text-xs" type="button" @click="deleteCurrency(c)">✕</button>
            </form>
          </li>
        </ul>
      </section>

      <!-- Accounts -->
      <section class="card">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="card-title">Accounts</h2>
          <button class="btn-ghost text-xs" @click="editAccount()">+ Add</button>
        </div>
        <ul class="divide-y divide-slate-100">
          <li v-for="a in ref$.accounts" :key="a.id">
            <button class="flex w-full items-center gap-3 py-2 text-left hover:bg-slate-50" :class="a.archived ? 'opacity-50' : ''" @click="editAccount(a)">
              <span class="h-3 w-3 shrink-0 rounded-full" :style="{ background: a.color ?? '#8a8a8a' }" />
              <span class="flex-1 text-sm">
                <span class="font-medium">{{ a.name }}</span>
                <span class="ml-1 text-xs text-slate-500">{{ a.kind }} · {{ a.currency }}<template v-if="a.archived"> · archived</template></span>
              </span>
              <span class="text-sm num">{{ ref$.money(a.balance, a.currency) }}</span>
            </button>
          </li>
        </ul>
      </section>

      <!-- Categories -->
      <section class="card">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="card-title">Categories</h2>
          <button class="btn-ghost text-xs" @click="catForm = { name: '', kind: 'expense', color: PALETTE[ref$.categories.length % PALETTE.length] }">+ Add</button>
        </div>
        <div v-for="kind in ['expense', 'income'] as const" :key="kind" class="mb-3">
          <p class="mb-1.5 text-xs font-medium text-slate-500 capitalize">{{ kind }}</p>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="c in ref$.categories.filter((x) => x.kind === kind)"
              :key="c.id"
              class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-xs font-medium hover:border-slate-400"
              @click="catForm = { ...c }"
            >
              <span class="h-2 w-2 rounded-full" :style="{ background: c.color ?? '#8a8a8a' }" />{{ c.name }}
            </button>
          </div>
        </div>
      </section>

      <!-- Backup -->
      <section class="card lg:col-span-2">
        <h2 class="card-title mb-1">Backup &amp; restore</h2>
        <p class="mb-3 text-xs text-slate-500">
          The SQLite file is a consistent snapshot (safe while the app is running). JSON exports can be restored here.
        </p>
        <div class="flex flex-wrap gap-2">
          <a href="/api/backup/sqlite" class="btn-ghost border border-slate-200">Download SQLite (.db)</a>
          <a href="/api/backup/json" class="btn-ghost border border-slate-200">Download JSON</a>
          <a href="/api/transactions.csv" class="btn-ghost border border-slate-200">Transactions CSV</a>
          <label class="btn-ghost cursor-pointer border border-amber-300 text-amber-800 hover:bg-amber-50">
            {{ restoring ? 'Restoring…' : 'Restore from JSON…' }}
            <input type="file" accept="application/json,.json" class="sr-only" :disabled="restoring" @change="restore" />
          </label>
        </div>
      </section>
    </div>

    <!-- Account modal -->
    <BaseModal v-if="acctForm" :title="acctForm.id ? 'Edit account' : 'New account'" @close="acctForm = null">
      <form class="grid grid-cols-2 gap-3" @submit.prevent="saveAccount">
        <div class="col-span-2">
          <label class="label" for="a-name">Name</label>
          <input id="a-name" v-model="acctForm.name" class="input" required maxlength="60" />
        </div>
        <div>
          <label class="label" for="a-kind">Type</label>
          <select id="a-kind" v-model="acctForm.kind" class="input">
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
          <input id="a-open" v-model.number="acctForm.opening_balance" class="input num" type="number" step="any" />
        </div>
        <div class="col-span-2">
          <span class="label">Colour</span>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="c in PALETTE"
              :key="c"
              type="button"
              class="h-7 w-7 rounded-full ring-offset-2"
              :class="acctForm.color === c ? 'ring-2 ring-slate-900' : ''"
              :style="{ background: c }"
              :aria-label="`Colour ${c}`"
              @click="acctForm.color = c"
            />
          </div>
        </div>
        <label v-if="acctForm.id" class="col-span-2 flex items-center gap-2 text-sm">
          <input v-model="acctForm.archived" type="checkbox" class="h-4 w-4 accent-slate-900" /> Archived (hidden from pickers and dashboard)
        </label>
        <div class="col-span-2 flex justify-between pt-2">
          <button v-if="acctForm.id" type="button" class="btn-danger" @click="deleteAccount">Delete</button>
          <span v-else />
          <button type="submit" class="btn-primary">Save</button>
        </div>
      </form>
    </BaseModal>

    <!-- Category modal -->
    <BaseModal v-if="catForm" :title="catForm.id ? 'Edit category' : 'New category'" @close="catForm = null">
      <form class="space-y-3" @submit.prevent="saveCategory">
        <div>
          <label class="label" for="c-name">Name</label>
          <input id="c-name" v-model="catForm.name" class="input" required maxlength="60" />
        </div>
        <div>
          <label class="label" for="c-kind">Kind</label>
          <select id="c-kind" v-model="catForm.kind" class="input">
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>
        </div>
        <div>
          <span class="label">Colour</span>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="c in PALETTE"
              :key="c"
              type="button"
              class="h-7 w-7 rounded-full ring-offset-2"
              :class="catForm.color === c ? 'ring-2 ring-slate-900' : ''"
              :style="{ background: c }"
              :aria-label="`Colour ${c}`"
              @click="catForm.color = c"
            />
          </div>
        </div>
        <div class="flex justify-between pt-2">
          <button v-if="catForm.id" type="button" class="btn-danger" @click="deleteCategory">Delete</button>
          <span v-else />
          <button type="submit" class="btn-primary">Save</button>
        </div>
      </form>
    </BaseModal>

    <!-- Currency modal -->
    <BaseModal v-if="newCur" title="Add currency" @close="newCur = null">
      <form class="grid grid-cols-2 gap-3" @submit.prevent="addCurrency">
        <div>
          <label class="label" for="n-code">Code</label>
          <input id="n-code" v-model="newCur.code" class="input uppercase" required maxlength="6" placeholder="THB" />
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
          <label class="label" for="n-dec">Decimals</label>
          <input id="n-dec" v-model.number="newCur.decimals" class="input" type="number" min="0" max="4" />
        </div>
        <div>
          <label class="label" for="n-rate">Units per 1 {{ ref$.base }}</label>
          <input id="n-rate" v-model.number="newCur.per_base" class="input num" type="number" min="0" step="any" required />
        </div>
        <div class="col-span-2 flex justify-end pt-2"><button type="submit" class="btn-primary">Add</button></div>
      </form>
    </BaseModal>
  </div>
</template>
