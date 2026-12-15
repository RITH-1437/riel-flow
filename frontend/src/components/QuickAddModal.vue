<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import BaseModal from './BaseModal.vue';
import { api } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { applyToBalances, deleteWithUndo, txBody } from '@/lib/txActions';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Transaction, TxKind } from '@/types';

const ref$ = useReferenceStore();
const ui = useUiStore();
const editing = ui.editing;
const preset = ui.preset;

// ------------------------------------------------------------ remembered defaults
const lastKey = (k: TxKind, field: string) => `sf:last:${k}:${field}`;
const remembered = (k: TxKind, field: string) => Number(localStorage.getItem(lastKey(k, field))) || null;
const exists = (id: number | null | undefined): id is number => !!id && ref$.activeAccounts.some((a) => a.id === id);
const incomeAcct = () => ref$.settings?.default_income_account_id ?? ref$.activeAccounts[0]?.id ?? null;
const spendAcct = () => ref$.activeAccounts.find((a) => a.kind === 'wallet' || a.kind === 'cash')?.id ?? ref$.activeAccounts[0]?.id ?? null;

function defaultsFor(k: TxKind) {
  const pick = (id: number | null, fallback: number | null) => (exists(id) ? id : fallback);
  if (k === 'expense') return { from: pick(remembered(k, 'account'), spendAcct()), to: null };
  if (k === 'income') return { from: pick(remembered(k, 'account'), incomeAcct()), to: null };
  const from = pick(remembered(k, 'account'), incomeAcct());
  const to = pick(remembered(k, 'to'), ref$.activeAccounts.find((a) => a.id !== from)?.id ?? null);
  return { from, to: to === from ? null : to };
}

// ------------------------------------------------------------ recent notes (quick chips)
interface RecentNote {
  note: string;
  kind: TxKind;
  category_id: number | null;
}
const RECENT = 'sf:recentNotes';
const recentNotes = ref<RecentNote[]>(JSON.parse(localStorage.getItem(RECENT) ?? '[]'));
function rememberNote(n: RecentNote) {
  if (!n.note) return;
  const list = [n, ...recentNotes.value.filter((r) => !(r.note.toLowerCase() === n.note.toLowerCase() && r.kind === n.kind))].slice(0, 24);
  localStorage.setItem(RECENT, JSON.stringify(list));
}
const catByName = (name: string) => ref$.categories.find((c) => c.name === name)?.id ?? null;
const STARTERS: RecentNote[] = [
  { note: 'Coffee', kind: 'expense', category_id: catByName('Food & Groceries') },
  { note: 'Lunch', kind: 'expense', category_id: catByName('Food & Groceries') },
  { note: 'Fuel', kind: 'expense', category_id: catByName('Transport') },
  { note: 'Tuk-tuk / PassApp', kind: 'expense', category_id: catByName('Transport') },
  { note: 'Groceries', kind: 'expense', category_id: catByName('Food & Groceries') },
  { note: 'Phone top-up', kind: 'expense', category_id: catByName('Utilities') },
];

// ------------------------------------------------------------ form state
const startKind: TxKind = editing?.kind ?? preset?.kind ?? 'expense';
const init = editing ? { from: editing.account_id, to: editing.to_account_id } : defaultsFor(startKind);
const kind = ref<TxKind>(startKind);
const amount = ref<string>(editing ? String(editing.amount) : preset?.amount ? String(preset.amount) : '');
const accountId = ref<number | null>(exists(preset?.account_id) ? preset!.account_id! : init.from);
const toAccountId = ref<number | null>(exists(preset?.to_account_id) ? preset!.to_account_id! : init.to);
if (toAccountId.value === accountId.value) accountId.value = ref$.activeAccounts.find((a) => a.id !== toAccountId.value)?.id ?? null;
const toAmount = ref<string>(editing?.to_amount != null ? String(editing.to_amount) : '');
// Starts untouched so the received amount follows amount changes; when editing, the original
// (possibly custom) rate is kept by scaling — see the watch below.
const toAmountTouched = ref(false);
const editRate = editing?.kind === 'transfer' && editing.to_amount ? editing.to_amount / editing.amount : null;
/** Payday-generated rows: only category and note may change (the server enforces this too). */
const locked = editing?.cycle_id != null;
const categoryId = ref<number | null>(editing?.category_id ?? (startKind === 'income' ? catByName('Salary') : null));
const date = ref(editing?.date ?? todayISO());
const note = ref(editing?.note ?? preset?.note ?? '');
const saving = ref(false);
const keepOpen = ref(false);
const amountInput = ref<HTMLInputElement>();

const account = computed(() => ref$.account(accountId.value));
const toAccount = computed(() => ref$.account(toAccountId.value));
const currency = computed(() => account.value?.currency ?? ref$.base);
const categories = computed(() => (kind.value === 'income' ? ref$.incomeCategories : ref$.expenseCategories));
const decimals = computed(() => ref$.currencyMap.get(currency.value)?.decimals ?? 2);
const crossCurrency = computed(
  () => kind.value === 'transfer' && !!account.value && !!toAccount.value && account.value.currency !== toAccount.value.currency,
);
const value = computed(() => Number(amount.value) || 0);

const presetAmounts = computed(() => {
  const perBase = ref$.currencyMap.get(currency.value)?.per_base ?? 1;
  // Whole-unit currencies with large per-base rates (riel) get riel-sized chips.
  return perBase >= 100 ? [2000, 5000, 10000, 20000, 50000] : [2, 5, 10, 20, 50];
});
const noteChips = computed(() => {
  const mine = recentNotes.value.filter((r) => r.kind === kind.value);
  const pool = kind.value === 'expense' ? [...mine, ...STARTERS.filter((s) => !mine.some((m) => m.note.toLowerCase() === s.note.toLowerCase()))] : mine;
  return pool.slice(0, 6);
});
function useNote(r: RecentNote) {
  note.value = r.note;
  if (r.category_id && kind.value !== 'transfer' && categories.value.some((c) => c.id === r.category_id)) categoryId.value = r.category_id;
}

// ------------------------------------------------------------ instant feedback
const balanceAfter = computed(() => {
  const a = account.value;
  if (!a || !value.value) return null;
  const prior = editing && editing.account_id === a.id ? (editing.kind === 'income' ? -editing.amount : editing.amount) : 0;
  return kind.value === 'income' ? a.balance + prior + value.value : a.balance + prior - value.value;
});
const secondaryEquivalent = computed(() => {
  if (!value.value) return null;
  const other = currency.value === ref$.base ? ref$.secondary : ref$.base;
  return other ? ref$.money(ref$.convert(value.value, currency.value, other), other) : null;
});
/** How this expense changes the dashboard's safe-to-spend/day. */
const safeImpact = computed(() => {
  const s = ref$.summary;
  const a = account.value;
  if (kind.value !== 'expense' || !s || !a || !value.value || s.period.days_left <= 0) return null;
  if (a.kind === 'savings' || a.kind === 'investment') return null;
  if (date.value < s.cycle.start_date || date.value > s.cycle.end_date) return null;
  const prior = editing?.kind === 'expense' ? ref$.convert(editing.amount, editing.currency, s.base_currency) : 0;
  const cost = ref$.convert(value.value, a.currency, s.base_currency) - prior;
  const after = Math.max(0, s.totals.spendable_remaining_base - cost) / s.period.days_left;
  return { before: s.totals.safe_daily_base, after, base: s.base_currency, big: after < s.totals.safe_daily_base * 0.85 };
});

watch([amount, accountId, toAccountId], () => {
  if (!crossCurrency.value || toAmountTouched.value) return;
  const to = toAccount.value!;
  if (value.value <= 0) toAmount.value = '';
  else if (editRate && accountId.value === editing!.account_id && toAccountId.value === editing!.to_account_id) {
    const f = 10 ** (ref$.currencyMap.get(to.currency)?.decimals ?? 2);
    toAmount.value = String(Math.round(value.value * editRate * f) / f);
  } else toAmount.value = String(ref$.convert(value.value, account.value!.currency, to.currency));
});
watch(kind, (k) => {
  if (!editing) {
    const d = defaultsFor(k);
    accountId.value = d.from;
    toAccountId.value = d.to;
  } else if (k === 'transfer' && !toAccountId.value) {
    toAccountId.value = ref$.activeAccounts.find((a) => a.id !== accountId.value)?.id ?? null;
  }
  if (categoryId.value && !categories.value.some((c) => c.id === categoryId.value)) categoryId.value = null;
  if (k === 'income' && !categoryId.value) categoryId.value = catByName('Salary');
  toAmountTouched.value = false;
  nextTick(() => amountInput.value?.focus());
});

/** Why Save can't run yet, in words (null when it can). */
const blockReason = computed(() => {
  if (!(value.value > 0)) return 'Enter an amount above 0';
  if (!accountId.value) return 'Choose a wallet';
  if (kind.value === 'transfer' && (!toAccountId.value || toAccountId.value === accountId.value)) return 'Pick a different wallet to send to';
  return null;
});
const canSave = computed(() => !blockReason.value);
/** Show the reason only once the user has typed something or tried to save. */
const touched = ref(false);
watch([amount, accountId, toAccountId, kind], () => (touched.value = true));

// ------------------------------------------------------------ save with undo
async function save() {
  touched.value = true;
  if (!canSave.value || saving.value) return;
  saving.value = true;
  const body: Record<string, unknown> = {
    kind: kind.value,
    amount: value.value,
    account_id: accountId.value,
    date: date.value,
    note: note.value.trim() || null,
    category_id: kind.value === 'transfer' ? null : categoryId.value,
    to_account_id: kind.value === 'transfer' ? toAccountId.value : null,
  };
  if (crossCurrency.value && toAmount.value) body.to_amount = Number(toAmount.value);
  const previous = editing ? { ...editing } : null;
  try {
    const saved = editing
      ? await api.put<Transaction>(`/transactions/${editing.id}`, body)
      : await api.post<Transaction>('/transactions', body);
    // Optimistic: move cached balances now; the refetch below reconciles.
    if (previous) applyToBalances(previous, -1);
    applyToBalances(saved, 1);
    localStorage.setItem(lastKey(kind.value, 'account'), String(accountId.value));
    if (kind.value === 'transfer') localStorage.setItem(lastKey('transfer', 'to'), String(toAccountId.value));
    rememberNote({ note: note.value.trim(), kind: kind.value, category_id: kind.value === 'transfer' ? null : categoryId.value });
    ui.changed();
    ref$.reloadAccounts();
    ref$.reloadCycles();

    const label = previous ? 'Changes saved' : `${kindLabel[kind.value]} added · ${ref$.money(saved.amount, saved.currency)}`;
    ui.toast(label, 'ok', {
      label: 'Undo',
      run: async () => {
        if (previous) await api.put(`/transactions/${previous.id}`, txBody(previous));
        else await api.del(`/transactions/${saved.id}`);
        ui.changed();
        await Promise.all([ref$.reloadAccounts(), ref$.reloadCycles()]);
        ui.toast(previous ? 'Edit undone' : 'Removed');
      },
    });

    if (keepOpen.value && !editing) {
      amount.value = '';
      note.value = '';
      toAmountTouched.value = false;
      nextTick(() => {
        touched.value = false;
        amountInput.value?.focus();
      });
    } else ui.closeQuickAdd();
  } catch (e) {
    ui.fail(e);
  } finally {
    saving.value = false;
  }
}

async function remove() {
  if (!editing) return;
  const t = editing;
  ui.closeQuickAdd();
  try {
    await deleteWithUndo(t);
    ref$.reloadCycles();
  } catch (e) {
    ui.fail(e);
  }
}

onMounted(() => nextTick(() => amountInput.value?.focus()));

const kindLabel: Record<TxKind, string> = { expense: 'Expense', transfer: 'Transfer', income: 'Income' };
const kinds: TxKind[] = ['expense', 'transfer', 'income'];
const kindHint: Record<TxKind, string> = {
  expense: 'Money leaving your wallets — counts toward budgets.',
  transfer: 'Moves money between your own wallets — never counted as spending.',
  income: 'Salary, bonus or any money coming in.',
};
</script>

<template>
  <BaseModal :title="editing ? 'Edit transaction' : 'Add expense, income or transfer'" :subtitle="kindHint[kind]" @close="ui.closeQuickAdd()">
    <form class="space-y-4" @submit.prevent="save">
      <div class="segmented grid w-full grid-cols-3" role="radiogroup" aria-label="Transaction type">
        <button
          v-for="k in kinds"
          :key="k"
          type="button"
          role="radio"
          class="seg inline-flex items-center justify-center gap-1.5 max-sm:h-10"
          :aria-checked="kind === k"
          :disabled="locked"
          @click="kind = k"
        >
          <AppIcon v-if="k === 'transfer'" name="swap" :size="14" />
          {{ k === 'income' ? 'Income' : kindLabel[k] }}
        </button>
      </div>

      <!-- amount -->
      <div>
        <label class="label" for="qa-amount">Amount</label>
        <div class="flex items-center rounded-xl border border-line-strong bg-surface px-3.5 focus-within:border-ink focus-within:ring-3 focus-within:ring-ink/8">
          <input
            id="qa-amount"
            ref="amountInput"
            v-model="amount"
            class="num h-13 w-full min-w-0 bg-transparent text-[26px] font-semibold outline-none placeholder:text-faint sm:h-14 sm:text-[28px]"
            type="number"
            :inputmode="decimals === 0 ? 'numeric' : 'decimal'"
            min="0"
            step="any"
            placeholder="0"
            :disabled="locked"
            required
          />
          <span class="num shrink-0 rounded-md bg-canvas px-2 py-1 text-xs font-semibold text-ink-2">{{ currency }}</span>
        </div>
        <p v-if="!editing" class="hint">e.g. 5,000 ៛ for a coffee</p>
        <div v-if="!locked" class="-mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] sm:mx-0 sm:px-0">
          <button
            v-for="p in presetAmounts"
            :key="p"
            type="button"
            class="num h-8 shrink-0 rounded-lg border border-line-strong px-2.5 text-xs font-semibold text-ink-2 transition hover:border-ink/40 hover:text-ink max-sm:h-10 max-sm:px-3"
            :class="value === p ? '!border-ink bg-ink !text-white' : ''"
            @click="amount = String(p)"
          >
            {{ ref$.money(p, currency) }}
          </button>
        </div>
        <p class="mt-2 flex min-h-4 flex-wrap justify-between gap-x-3 gap-y-1 text-xs text-muted">
          <span v-if="secondaryEquivalent" class="num">≈ {{ secondaryEquivalent }}</span>
          <span v-else />
          <span v-if="balanceAfter !== null && account" class="truncate">
            {{ account.name }} after
            <b class="num" :class="balanceAfter < 0 ? 'text-bad-ink' : 'text-ink'">{{ ref$.money(balanceAfter, account.currency) }}</b>
          </span>
        </p>
        <p
          v-if="safeImpact"
          class="mt-2 flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
          :class="safeImpact.big ? 'bg-warn/10 text-warn-ink' : 'bg-canvas text-ink-2'"
        >
          <AppIcon :name="safeImpact.big ? 'alert' : 'sparkle'" :size="14" />
          <span>
            Safe to spend / day
            <b class="num">{{ ref$.money(safeImpact.before, safeImpact.base) }}</b> →
            <b class="num">{{ ref$.money(safeImpact.after, safeImpact.base) }}</b>
          </span>
        </p>
      </div>

      <!-- accounts -->
      <div v-if="kind === 'transfer'" class="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <div class="min-w-0">
          <label class="label" for="qa-account">From</label>
          <select id="qa-account" v-model="accountId" class="input" :disabled="locked">
            <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }} · {{ a.currency }}</option>
          </select>
        </div>
        <button type="button" class="btn-icon mb-0.5 max-sm:h-11 max-sm:w-11" aria-label="Swap direction" :disabled="locked" @click="[accountId, toAccountId] = [toAccountId, accountId]">
          <AppIcon name="swap" />
        </button>
        <div class="min-w-0">
          <label class="label" for="qa-to">To</label>
          <select id="qa-to" v-model="toAccountId" class="input" :disabled="locked">
            <option v-for="a in ref$.activeAccounts.filter((x) => x.id !== accountId)" :key="a.id" :value="a.id">{{ a.name }} · {{ a.currency }}</option>
          </select>
        </div>
      </div>
      <div v-else>
        <label class="label" for="qa-account">{{ kind === 'income' ? 'Received into' : 'Paid from' }}</label>
        <select id="qa-account" v-model="accountId" class="input" :disabled="locked">
          <option v-for="a in ref$.activeAccounts" :key="a.id" :value="a.id">{{ a.name }} · {{ a.currency }}</option>
        </select>
      </div>

      <div v-if="crossCurrency" class="rounded-xl bg-canvas p-3">
        <label class="label" for="qa-toamt">Received in {{ toAccount!.name }}</label>
        <div class="flex items-center gap-2">
          <input id="qa-toamt" v-model="toAmount" class="input num" type="number" inputmode="decimal" min="0" step="any" :disabled="locked" @input="toAmountTouched = true" />
          <span class="num shrink-0 text-xs font-semibold text-ink-2">{{ toAccount!.currency }}</span>
        </div>
        <p class="hint">Pre-filled at <span class="num">{{ ref$.rateLabel() }}</span>. Change it if the money changer gave a different rate.</p>
      </div>

      <!-- category -->
      <div v-if="kind !== 'transfer'">
        <span class="label">Category</span>
        <!-- phones: two swipeable rows instead of a tall wrap; sm+: wrap -->
        <div class="-mx-4 grid auto-cols-max grid-flow-col grid-rows-2 gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          <button
            v-for="c in categories"
            :key="c.id"
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition max-sm:h-11 max-sm:px-3"
            :class="categoryId === c.id ? 'border-ink bg-ink text-white' : 'border-line-strong text-ink-2 hover:border-ink/40'"
            :aria-pressed="categoryId === c.id"
            @click="categoryId = categoryId === c.id ? null : c.id"
          >
            <span class="dot" :style="{ background: c.color ?? '#8a8a8a' }" />
            {{ c.name }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-[minmax(0,9.5rem)_1fr] gap-3">
        <div>
          <label class="label" for="qa-date">Date</label>
          <input id="qa-date" v-model="date" class="input num" type="date" :disabled="locked" required />
        </div>
        <div class="min-w-0">
          <label class="label" for="qa-note">Note</label>
          <input id="qa-note" v-model="note" class="input" type="text" maxlength="500" placeholder="e.g. Lunch with team (optional)" />
        </div>
      </div>
      <div v-if="noteChips.length && !editing" class="-mx-4 -mt-2 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        <button
          v-for="r in noteChips"
          :key="r.note"
          type="button"
          class="hit h-9 shrink-0 rounded-md bg-canvas px-2.5 text-xs font-medium whitespace-nowrap text-ink-2 transition hover:bg-ink/8 sm:h-7 sm:px-2"
          @click="useNote(r)"
        >
          {{ r.note }}
        </button>
      </div>

      <p v-if="editing?.cycle_id" class="flex gap-2 rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn-ink">
        <AppIcon name="alert" class="mt-px" />
        This was created by a payday. To change it, delete that payday on the Payday page and record it again. You can still change the category and note here.
      </p>

      <p v-if="touched && blockReason" class="flex items-center gap-2 text-xs font-semibold text-bad-ink max-sm:text-[13px]" role="status">
        <AppIcon name="alert" :size="14" />{{ blockReason }}
      </p>

      <!-- sticky footer keeps the primary action in the thumb zone on mobile -->
      <div class="sticky -bottom-[max(1.25rem,env(safe-area-inset-bottom))] -mx-4 flex items-center justify-between gap-2 border-t border-line bg-surface px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:-bottom-5 sm:-mx-5 sm:px-5 sm:pb-5">
        <button v-if="editing && !locked" type="button" class="btn-danger -ml-2 max-sm:h-11" @click="remove"><AppIcon name="trash" />Delete</button>
        <span v-else-if="editing" />
        <label v-else class="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold text-ink-2 sm:min-h-0">
          <input v-model="keepOpen" type="checkbox" class="h-4 w-4 accent-ink" /> Add another
        </label>
        <button
          type="submit"
          class="btn-primary min-w-32 max-sm:h-11 max-sm:flex-1"
          :class="canSave ? '' : 'opacity-50'"
          :aria-disabled="!canSave"
          :disabled="saving"
          @click="touched = true"
        >
          {{ saving ? 'Saving…' : editing ? 'Save changes' : `Save ${kindLabel[kind].toLowerCase()}` }}
        </button>
      </div>
    </form>
  </BaseModal>
</template>
