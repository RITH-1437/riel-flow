import { all, get } from '../db/index.js';
import { notFound } from '../lib/http.js';
import { Fx } from './currency.js';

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

/** Rounds away float residue (e.g. -0.0000001) to the account currency's decimals. */
function rounded(a: AccountWithBalance, fx: Fx): AccountWithBalance {
  const balance = fx.round(a.balance, a.currency);
  return { ...a, balance: balance === 0 ? 0 : balance };
}

export function listAccounts(): AccountWithBalance[] {
  const fx = new Fx();
  return all<AccountWithBalance>(`${BALANCE_SQL} ORDER BY a.archived, a.sort_order, a.id`).map((a) => rounded(a, fx));
}

export function getAccount(id: number): AccountWithBalance {
  const a = get<AccountWithBalance>(`${BALANCE_SQL} WHERE a.id = :id`, { id });
  if (!a) throw notFound('Account');
  return rounded(a, new Fx());
}
