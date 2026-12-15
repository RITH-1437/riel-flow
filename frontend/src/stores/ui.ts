import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { Transaction, TxKind } from '@/types';

interface ToastAction {
  label: string;
  run: () => unknown;
}
interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
  action?: ToastAction;
}
export interface QuickAddPreset {
  kind?: TxKind;
  account_id?: number | null;
  to_account_id?: number | null;
  amount?: number;
  note?: string;
}

/** Server field names → words people use in the app. */
const FIELD_NAMES: Record<string, string> = {
  account_id: 'Wallet',
  to_account_id: 'Send-to wallet',
  target_account_id: 'Wallet',
  default_income_account_id: 'Salary wallet',
  category_id: 'Category',
  amount: 'Amount',
  to_amount: 'Received amount',
  opening_balance: 'Starting balance',
  per_base: 'Rate',
  payday_day: 'Payday',
  payday_adjust: 'Weekend payday',
  default_salary_amount: 'Salary',
  base_currency: 'Main currency',
  decimals: 'Decimal places',
  value: 'Value',
  method: 'Rule type',
  name: 'Name',
  code: 'Code',
  symbol: 'Symbol',
  date: 'Date',
  note: 'Note',
  kind: 'Type',
};

/** The server words per-entity conflicts itself; only raw SQLite text and field names need translating. */
export function friendlyError(msg: string): string {
  if (/FOREIGN KEY constraint/i.test(msg)) return 'This is still used by other data — remove what uses it first.';
  return msg.replace(/"([a-z_]+)"/g, (m, k: string) => (Object.hasOwn(FIELD_NAMES, k) ? FIELD_NAMES[k] : m));
}

export const useUiStore = defineStore('ui', () => {
  const quickAddOpen = ref(false);
  const editing = ref<Transaction | null>(null);
  const preset = ref<QuickAddPreset | null>(null);
  /** Bumped whenever data changes so views can refetch. */
  const dataVersion = ref(0);
  const toasts = ref<Toast[]>([]);
  let seq = 0;

  function openQuickAdd(tx: Transaction | null = null, p: QuickAddPreset | null = null) {
    editing.value = tx;
    preset.value = p;
    quickAddOpen.value = true;
  }
  function closeQuickAdd() {
    quickAddOpen.value = false;
    editing.value = null;
    preset.value = null;
  }
  function changed() {
    dataVersion.value++;
  }
  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }
  function toast(text: string, tone: Toast['tone'] = 'ok', action?: ToastAction) {
    const id = ++seq;
    toasts.value = [...toasts.value.slice(-2), { id, text, tone, action }];
    setTimeout(() => dismiss(id), action ? 7000 : tone === 'error' ? 6000 : 3000);
  }
  function fail(e: unknown) {
    toast(friendlyError(e instanceof Error ? e.message : String(e)), 'error');
  }
  async function runAction(t: Toast) {
    dismiss(t.id);
    try {
      await t.action?.run();
    } catch (e) {
      fail(e);
    }
  }

  return { quickAddOpen, editing, preset, dataVersion, toasts, openQuickAdd, closeQuickAdd, changed, toast, fail, dismiss, runAction };
});
