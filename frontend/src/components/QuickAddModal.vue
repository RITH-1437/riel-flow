<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import BaseModal from './BaseModal.vue';
import { api } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { TxKind } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const editing = ui.editing;

const LAST_ACCOUNT = 'sf:lastAccount';
const kind = ref<TxKind>(editing?.kind ?? 'expense');
const amount = ref<string>(editing ? String(editing.amount) : '');
const accountId = ref<number | null>(editing?.account_id ?? (Number(localStorage.getItem(LAST_ACCOUNT)) || null));
const toAccountId = ref<number | null>(editing?.to_account_id ?? null);
const toAmount = ref<string>(editing?.to_amount != null ? String(editing.to_amount) : '');
const toAmountTouched = ref(!!editing && editing.kind === 'transfer');
const categoryId = ref<number | null>(editing?.category_id ?? null);
const date = ref(editing?.date ?? todayISO());
const note = ref(editing?.note ?? '');
const saving = ref(false);
const amountInput = ref<HTMLInputElement>();

if (!ref$.activeAccounts.some((a) => a.id === accountId.value)) accountId.value = ref$.activeAccounts[0]?.id ?? null;

const account = computed(() => ref$.account(accountId.value));
const toAccount = computed(() => ref$.account(toAccountId.value));
const categories = computed(() => (kind.value === 'income' ? ref$.incomeCategories : ref$.expenseCategories));
const crossCurrency = computed(
  () => kind.value === 'transfer' && account.value && toAccount.value && account.value.currency !== toAccount.value.currency,
);

function convert(v: number, from: string, to: string) {
  const f = ref$.currencyMap.get(from);
  const t = ref$.currencyMap.get(to);
  if (!f || !t) return v;
  const factor = 10 ** t.decimals;
  return Math.round((v / f.per_base) * t.per_base * factor) / factor;
}

// Suggest converted amount for cross-currency transfers until the user overrides it.
watch([amount, accountId, toAccountId], () => {
  if (!crossCurrency.value || toAmountTouched.value) return;
  const v = Number(amount.value);
  toAmount.value = v > 0 ? String(convert(v, account.value!.currency, toAccount.value!.currency)) : '';
});
watch(kind, (k) => {
  if (categoryId.value && !categories.value.some((c) => c.id === categoryId.value)) categoryId.value = null;
  if (k === 'transfer' && !toAccountId.value)
    toAccountId.value = ref$.activeAccounts.find((a) => a.id !== accountId.value)?.id ?? null;
});

const canSave = computed(
  () =>
    Number(amount.value) > 0 &&
    accountId.value &&
    (kind.value !== 'transfer' || (toAccountId.value && toAccountId.value !== accountId.value)),
);

async function save() {
  if (!canSave.value || saving.value) return;
  saving.value = true;
  const body: Record<string, unknown> = {
    kind: kind.value,
    amount: Number(amount.value),
    account_id: accountId.value,
    date: date.value,
    note: note.value || null,
    category_id: kind.value === 'transfer' ? null : categoryId.value,
    to_account_id: kind.value === 'transfer' ? toAccountId.value : null,
  };
  if (crossCurrency.value && toAmount.value) body.to_amount = Number(toAmount.value);
  try {
    if (editing) await api.put(`/transactions/${editing.id}`, body);
    else await api.post('/transactions', body);
    localStorage.setItem(LAST_ACCOUNT, String(accountId.value));
    ui.toast(editing ? 'Transaction updated' : 'Transaction added');
    ui.changed();
    ui.closeQuickAdd();
  } catch (e) {
    ui.fail(e);
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!editing || !confirm('Delete this transaction?')) return;
  try {
    await api.del(`/transactions/${editing.id}`);
    ui.toast('Transaction deleted');
    ui.changed();
    ui.closeQuickAdd();
  } catch (e) {
    ui.fail(e);
  }
}

onMounted(() => nextTick(() => amountInput.value?.focus()));

const kinds: { value: TxKind; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
];
</script>

<template>
  <BaseModal :title="editing ? 'Edit transaction' : 'Quick add'" @close="ui.closeQuickAdd()">
    <form class="space-y-4" @submit.prevent="save">
      <div class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Type">
        <button
          v-for="k in kinds"
          :key="k.value"
          type="button"
          role="radio"
          :aria-checked="kind === k.value"
          class="rounded-md py-1.5 text-sm font-medium transition"
          :class="kind === k.value ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          @click="kind = k.value"
        >
          {{ k.label }}
        </button>
      </div>

      <div>
        <label class="label" for="qa-amount">Amount</label>
        <div class="relative">
          <input
            id="qa-amount"
            ref="amountInput"
            v-model="amount"
            class="input pr-16 text-2xl font-semibold num"
            type="number"
            inputmode="decimal"
            min="0"
            :step="account && ref$.currencyMap.get(account.currency)?.decimals === 0 ? 100 : 0.01"
            placeholder="0"
            required
          />
          <span class="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm font-medium text-slate-500">
            {{ account?.currency }}
          </span>
        </div>
      </div>

      <div class="grid gap-3" :class="kind === 'transfer' ? 'grid-cols-2' : 'grid-cols-1'">
        <div>
          <label class="label" for="qa-account">{{ kind === 'transfer' ? 'From' : 'Account' }}</label>
          <select id="qa-account" v-model="accountId" class="input">
            <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }} ({{ a.currency }})</option>
          </select>
        </div>
        <div v-if="kind === 'transfer'">
          <label class="label" for="qa-to">To</label>
          <select id="qa-to" v-model="toAccountId" class="input">
            <option v-for="a in ref$.activeAccounts.filter((x) => x.id !== accountId)" :key="a.id" :value="a.id">
              {{ a.name }} ({{ a.currency }})
            </option>
          </select>
        </div>
      </div>

      <div v-if="crossCurrency">
        <label class="label" for="qa-toamt">Received in {{ toAccount!.name }} ({{ toAccount!.currency }})</label>
        <input id="qa-toamt" v-model="toAmount" class="input num" type="number" min="0" step="any" @input="toAmountTouched = true" />
        <p class="mt-1 text-xs text-slate-500">Pre-filled from your exchange rate. Edit it if the actual rate was different.</p>
      </div>

      <div v-if="kind !== 'transfer'">
        <span class="label">Category</span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="c in categories"
            :key="c.id"
            type="button"
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition"
            :class="categoryId === c.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-700 hover:border-slate-400'"
            :aria-pressed="categoryId === c.id"
            @click="categoryId = categoryId === c.id ? null : c.id"
          >
            <span class="h-2 w-2 rounded-full" :style="{ background: c.color ?? '#8a8a8a' }" />
            {{ c.name }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="label" for="qa-date">Date</label>
          <input id="qa-date" v-model="date" class="input" type="date" required />
        </div>
        <div>
          <label class="label" for="qa-note">Note</label>
          <input id="qa-note" v-model="note" class="input" type="text" maxlength="500" placeholder="Optional" />
        </div>
      </div>

      <p v-if="editing?.cycle_id" class="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
        This was created by a payday split. Editing it changes balances but not the cycle's recorded allocation.
      </p>

      <div class="flex items-center justify-between gap-2 pt-1">
        <button v-if="editing" type="button" class="btn-danger" @click="remove">Delete</button>
        <span v-else class="hidden text-xs text-slate-400 sm:block">Press <kbd class="rounded border px-1">Enter</kbd> to save</span>
        <button type="submit" class="btn-primary min-w-28" :disabled="!canSave || saving">{{ saving ? 'Saving…' : 'Save' }}</button>
      </div>
    </form>
  </BaseModal>
</template>
