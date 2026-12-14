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
    run('INSERT INTO settings (key, value) VALUES (:k, :v)', {
      k: 'default_income_account_id',
      v: JSON.stringify(payroll),
    });

    const cats: [string, string, string][] = [
      ['Food & Drink', 'expense', '#f47230'],
      ['Transport', 'expense', '#257de0'],
      ['Housing', 'expense', '#6a4ce2'],
      ['Utilities', 'expense', '#00b894'],
      ['Shopping', 'expense', '#ee7fac'],
      ['Health', 'expense', '#ec4647'],
      ['Entertainment', 'expense', '#f2a600'],
      ['Family', 'expense', '#008a17'],
      ['Other', 'expense', '#8a8a8a'],
      ['Salary', 'income', '#257de0'],
      ['Other Income', 'income', '#008a17'],
    ];
    for (const [name, kind, color] of cats)
      run('INSERT INTO categories (name, kind, color) VALUES (:name, :kind, :color)', { name, kind, color });

    const rule = (name: string, method: string, value: number, currency: string | null, target: number, sort: number) =>
      run(
        `INSERT INTO allocation_rules (name, method, value, currency, target_account_id, sort_order)
         VALUES (:name, :method, :value, :currency, :target, :sort)`,
        { name, method, value, currency, target, sort },
      );
    rule('Pay yourself first', 'percent', 20, null, savings, 0);
    rule('Riel cash for the month', 'fixed', 100, 'USD', cash, 1);
    rule('Day-to-day spending', 'percent', 40, null, spending, 2);
  });
}
