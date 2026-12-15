export type AccountKind = 'bank' | 'cash' | 'savings' | 'wallet' | 'investment';
export type TxKind = 'income' | 'expense' | 'transfer';
export type PaydayAdjust = 'none' | 'previous_business_day' | 'next_business_day';

export interface Settings {
  base_currency: string;
  payday_day: number;
  payday_adjust: PaydayAdjust;
  default_salary_amount: number;
  default_income_account_id: number | null;
  last_backup_at: string | null;
  last_backup_kind: 'sqlite' | 'json' | null;
  last_restore_at: string | null;
}

export interface Currency {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  per_base: number;
}

export interface Account {
  id: number;
  name: string;
  currency: string;
  kind: AccountKind;
  opening_balance: number;
  color: string | null;
  archived: number;
  sort_order: number;
  balance: number;
  base_balance: number;
}

export interface Category {
  id: number;
  name: string;
  kind: 'expense' | 'income';
  color: string | null;
}

export interface Rule {
  id: number;
  name: string;
  method: 'fixed' | 'percent';
  value: number;
  currency: string | null;
  target_account_id: number;
  account_name: string;
  account_currency: string;
  sort_order: number;
  active: number;
}

export interface Transaction {
  id: number;
  date: string;
  kind: TxKind;
  account_id: number;
  account_name: string;
  currency: string;
  amount: number;
  to_account_id: number | null;
  to_account_name: string | null;
  to_currency: string | null;
  to_amount: number | null;
  category_id: number | null;
  category_name: string | null;
  category_color: string | null;
  note: string | null;
  cycle_id: number | null;
}

export interface TxPage {
  items: Transaction[];
  count: number;
  limit: number;
  offset: number;
  totals: { base_currency: string; income: number; expense: number };
}

export interface SplitLine {
  rule_id: number;
  rule_name: string;
  method: 'fixed' | 'percent';
  value: number;
  account_id: number;
  account_name: string;
  account_currency: string;
  amount: number;
  to_amount: number;
  stays_in_income_account: boolean;
}

export interface SplitPlan {
  amount: number;
  currency: string;
  income_account_id: number;
  lines: SplitLine[];
  unallocated: number;
  warnings: string[];
}

export interface Cycle {
  id: number;
  start_date: string;
  end_date: string;
  salary_amount: number;
  salary_currency: string;
  income_account_id: number;
  note: string | null;
}

export interface CycleListItem extends Cycle {
  rates: { base: string; per_base: Record<string, number> } | null;
  salary_base: number;
  spent_base: number;
  saved_base: number;
}

export interface Budget {
  account_id: number;
  account_name: string;
  kind: AccountKind;
  color: string | null;
  currency: string;
  label: string;
  allocated: number;
  spent: number;
  remaining: number;
  base_allocated: number;
  base_spent: number;
  ratio: number | null;
}

export interface SankeyData {
  /** Wallet nodes also carry their end balance in the wallet's own currency. */
  nodes: { name: string; label: string; color?: string; balance?: number; currency?: string }[];
  /** `native`: the same amount in the wallet's currency, when that isn't the base currency. */
  links: { source: string; target: string; value: number; native?: { amount: number; currency: string } }[];
}

export interface CycleSummary {
  cycle: Cycle;
  base_currency: string;
  /** Latest cycle: counts everything since its payday, so its end balances are the live ones. */
  is_open: boolean;
  period: { today: string; days_total: number; days_elapsed: number; days_left: number };
  salary: { amount: number; currency: string; base: number };
  unallocated: { amount: number; currency: string };
  budgets: Budget[];
  by_category: { category_id: number | null; name: string; color: string | null; base: number }[];
  totals: {
    income_base: number;
    expense_base: number;
    net_base: number;
    in_wallets_base: number;
    spendable_remaining_base: number;
    safe_daily_base: number;
  };
  sankey: SankeyData;
}

export interface Dashboard {
  base_currency: string;
  payday: { today: string; date: string; days: number };
  accounts: Account[];
  net_worth_base: number;
  cycle: CycleSummary | null;
  recent: Transaction[];
}
