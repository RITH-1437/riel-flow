import { api } from '@/lib/api';
import { useReferenceStore } from '@/stores/reference';
import { useUiStore } from '@/stores/ui';
import type { Transaction } from '@/types';

/** The fields that recreate a transaction exactly. */
export function txBody(t: Transaction) {
  return {
    kind: t.kind,
    date: t.date,
    account_id: t.account_id,
    amount: t.amount,
    to_account_id: t.to_account_id,
    to_amount: t.to_amount,
    category_id: t.category_id,
    note: t.note,
  };
}

/** Apply a transaction's effect to cached balances right away (sign = +1 add, -1 remove). */
export function applyToBalances(t: Pick<Transaction, 'kind' | 'account_id' | 'amount' | 'to_account_id' | 'to_amount'>, sign: 1 | -1) {
  const ref$ = useReferenceStore();
  const from = ref$.account(t.account_id);
  if (from) from.balance += sign * (t.kind === 'income' ? t.amount : -t.amount);
  if (t.kind === 'transfer') {
    const to = ref$.account(t.to_account_id);
    if (to && t.to_amount) to.balance += sign * t.to_amount;
  }
}

/** Delete with an undo toast instead of a confirm dialog. */
export async function deleteWithUndo(t: Transaction, onOptimistic?: () => void) {
  const ui = useUiStore();
  const ref$ = useReferenceStore();
  onOptimistic?.();
  applyToBalances(t, -1);
  try {
    await api.del(`/transactions/${t.id}`);
  } catch (e) {
    applyToBalances(t, 1);
    ui.changed();
    throw e;
  }
  ui.changed();
  ref$.reloadAccounts();
  ui.toast('Transaction deleted', 'ok', {
    label: 'Undo',
    run: async () => {
      await api.post('/transactions', txBody(t));
      ui.changed();
      await ref$.reloadAccounts();
      ui.toast('Restored');
    },
  });
}
