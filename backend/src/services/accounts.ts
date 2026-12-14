import { all, get } from '../db/index.js';
import { notFound } from '../lib/http.js';

export interface Account {
  id: number;
  name: string;
  currency: string;
  kind: 'bank' | 'cash' | 'savings' | 'wallet' | 'investment';
  opening_balance: number;
  color: string | null;
  archived: number;
  sort_order: number;
  created_at: string;
}

export interface AccountWithBalance extends Account {
  balance: number;
}

const BALANCE_SQL = `
  SELECT a.*,
    a.opening_balance
    + COALESCE((SELECT SUM(amount)    FROM transactions WHERE account_id = a.id AND kind = 'income'), 0)
    - COALESCE((SELECT SUM(amount)    FROM transactions WHERE account_id = a.id AND kind IN ('expense','transfer')), 0)
    + COALESCE((SELECT SUM(to_amount) FROM transactions WHERE to_account_id = a.id AND kind = 'transfer'), 0)
    AS balance
  FROM accounts a`;

export function listAccounts(): AccountWithBalance[] {
  return all<AccountWithBalance>(`${BALANCE_SQL} ORDER BY a.archived, a.sort_order, a.id`);
}

export function getAccount(id: number): AccountWithBalance {
  const a = get<AccountWithBalance>(`${BALANCE_SQL} WHERE a.id = :id`, { id });
  if (!a) throw notFound('Account');
  return a;
}
