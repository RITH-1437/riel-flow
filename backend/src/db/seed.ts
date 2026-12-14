import { get, run, tx } from './index.js';

/** Seeds sensible starter data on a brand-new database only. Everything is editable in the UI. */
export function seed() {
  const has = get<{ n: number }>('SELECT COUNT(*) AS n FROM currencies');
  if (has && has.n > 0) return;

  tx(() => {
    const settings: Record<string, unknown> = {
      base_currency: 'USD',
      payday_day: 25,
      payday_adjust: 'previous_business_day',
      default_salary_amount: 1000,
    };
    for (const [key, value] of Object.entries(settings))
      run('INSERT INTO settings (key, value) VALUES (:key, :value)', { key, value: JSON.stringify(value) });

    run(`INSERT INTO currencies VALUES ('USD', 'US Dollar', '$', 2, 1)`);
    run(`INSERT INTO currencies VALUES ('KHR', 'Cambodian Riel', '៛', 0, 4100)`);

    const acct = (name: string, currency: string, kind: string, color: string, sort: number) =>
      run(
        `INSERT INTO accounts (name, currency, kind, color, sort_order)
         VALUES (:name, :currency, :kind, :color, :sort)`,
        { name, currency, kind, color, sort },
      ).id;
    const payroll = acct('Payroll', 'USD', 'bank', '#257de0', 0);
    const spending = acct('Daily Spending', 'USD', 'wallet', '#f47230', 1);
    const cash = acct('Cash Riel', 'KHR', 'cash', '#00b894', 2);
    const savings = acct('Savings', 'USD', 'savings', '#6a4ce2', 3);
    const emergency = acct('Emergency Fund', 'USD', 'savings', '#ec4647', 4);
    const goals = acct('Goals', 'USD', 'savings', '#f2a600', 5);
    const investment = acct('Investment', 'USD', 'investment', '#008a17', 6);
    run('INSERT INTO settings (key, value) VALUES (:k, :v)', {
      k: 'default_income_account_id',
      v: JSON.stringify(payroll),
    });

    const cats: [string, string, string][] = [
      ['Food & Groceries', 'expense', '#f47230'],
      ['Transport', 'expense', '#257de0'],
      ['Rent / Housing', 'expense', '#6a4ce2'],
      ['Utilities', 'expense', '#00b894'],
      ['Family Support', 'expense', '#008a17'],
      ['Loan / Installment', 'expense', '#ec4647'],
      ['Insurance / Health', 'expense', '#ee7fac'],
      ['Shopping & Personal Care', 'expense', '#f2a600'],
      ['Entertainment', 'expense', '#338ced'],
      ['Gifts & Ceremonies', 'expense', '#e24d8b'],
      ['Other', 'expense', '#8a8a8a'],
      ['Salary', 'income', '#257de0'],
      ['Other Income', 'income', '#008a17'],
    ];
    for (const [name, kind, color] of cats)
      run('INSERT INTO categories (name, kind, color) VALUES (:name, :kind, :color)', { name, kind, color });

    // Applied top to bottom on payday: must-haves first, wants last.
    const rules: [name: string, method: 'percent' | 'fixed', value: number, target: number, active: boolean][] = [
      ['Personal Saving', 'percent', 15, savings, true],
      ['Emergency Fund', 'percent', 5, emergency, true],
      ['Investment', 'percent', 5, investment, true],
      ['Rent / Housing', 'fixed', 200, payroll, true],
      ['Utilities', 'fixed', 40, payroll, true],
      ['Loan / Installment', 'fixed', 50, payroll, false],
      ['Insurance / Health', 'fixed', 15, payroll, false],
      ['Family Support', 'fixed', 50, cash, true],
      ['Food & Groceries', 'fixed', 150, cash, true],
      ['Transport', 'fixed', 40, cash, true],
      ['Goal Saving', 'fixed', 30, goals, true],
      ['Daily Spending', 'percent', 10, spending, true],
      ['Entertainment', 'percent', 5, spending, true],
      ['Shopping & Personal Care', 'percent', 3, spending, true],
      ['Gifts & Ceremonies', 'percent', 2, goals, true],
    ];
    rules.forEach(([name, method, value, target, active], sort) =>
      run(
        `INSERT INTO allocation_rules (name, method, value, currency, target_account_id, sort_order, active)
         VALUES (:name, :method, :value, :currency, :target, :sort, :active)`,
        { name, method, value, currency: method === 'fixed' ? 'USD' : null, target, sort, active },
      ),
    );
  });
}
