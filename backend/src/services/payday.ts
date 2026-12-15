import { all, get, run, tx } from '../db/index.js';
import { addDays, paydayAfter, paydayOnOrAfter, scheduledPaydayFor, today } from '../lib/dates.js';
import { conflict, notFound } from '../lib/http.js';
import { getAccount } from './accounts.js';
import { Fx } from './currency.js';
import { getSettings } from './settings.js';

interface RuleRow {
  id: number;
  name: string;
  method: 'fixed' | 'percent';
  value: number;
  currency: string | null;
  target_account_id: number;
  account_name: string;
  account_currency: string;
}

export interface SplitLine {
  rule_id: number;
  rule_name: string;
  method: 'fixed' | 'percent';
  value: number;
  account_id: number;
  account_name: string;
  account_currency: string;
  /** In salary currency. */
  amount: number;
  /** In target account currency. */
  to_amount: number;
  /** Target is the income account itself: earmarked, no transfer is created. */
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

/**
 * Applies active rules in sort order. Percent rules take a share of the gross salary;
 * fixed rules take a set amount (converted into salary currency). Each rule is capped at
 * what is left, so the split can never exceed the salary. The remainder stays in the
 * income account as "unallocated".
 */
export function planSplit(amount: number, incomeAccountId: number, fx = new Fx()): SplitPlan {
  const income = getAccount(incomeAccountId);
  const cur = income.currency;
  const rules = all<RuleRow>(`
    SELECT r.*, a.name AS account_name, a.currency AS account_currency
    FROM allocation_rules r JOIN accounts a ON a.id = r.target_account_id
    WHERE r.active = 1 AND a.archived = 0
    ORDER BY r.sort_order, r.id`);

  const gross = fx.round(amount, cur);
  let remaining = gross;
  const lines: SplitLine[] = [];
  const warnings: string[] = [];

  for (const r of rules) {
    const want =
      r.method === 'percent'
        ? fx.round((gross * r.value) / 100, cur)
        : fx.convert(r.value, r.currency ?? r.account_currency, cur);
    const take = Math.min(want, remaining);
    // Same-currency fixed rule that isn't capped: deliver the exact amount (no round trip via salary currency).
    const ruleCur = r.method === 'fixed' ? (r.currency ?? r.account_currency) : null;
    const exact = take === want && ruleCur === r.account_currency ? fx.round(r.value, r.account_currency) : null;
    if (take < want)
      warnings.push(
        take <= 0
          ? `"${r.name}": no money left to allocate`
          : `"${r.name}" capped at ${take} ${cur} (wanted ${want})`,
      );
    if (take <= 0) continue;
    remaining = fx.round(remaining - take, cur);
    lines.push({
      rule_id: r.id,
      rule_name: r.name,
      method: r.method,
      value: r.value,
      account_id: r.target_account_id,
      account_name: r.account_name,
      account_currency: r.account_currency,
      amount: take,
      to_amount: exact ?? fx.convert(take, cur, r.account_currency),
      stays_in_income_account: r.target_account_id === incomeAccountId,
    });
  }

  return { amount: gross, currency: cur, income_account_id: incomeAccountId, lines, unallocated: remaining, warnings };
}

export interface PaydayInput {
  date: string;
  amount: number;
  account_id: number;
  note?: string;
}

/** Records salary income, creates a new cycle, and posts the split transfers — atomically. */
export function runPayday(input: PaydayInput): number {
  return tx(() => {
    if (get('SELECT 1 FROM cycles WHERE start_date = :d', { d: input.date }))
      throw conflict(`A payday is already recorded on ${input.date}`);

    const fx = new Fx();
    const s = getSettings();
    const plan = planSplit(input.amount, input.account_id, fx);

    // Cycle ends the day before the scheduled payday after the one this salary belongs to (so an
    // early salary still covers a full cycle), or before an already-recorded later cycle.
    const scheduled = scheduledPaydayFor(input.date, s.payday_day, s.payday_adjust);
    let end = addDays(paydayAfter(scheduled, s.payday_day, s.payday_adjust), -1);
    const later = get<{ start_date: string }>(
      'SELECT start_date FROM cycles WHERE start_date > :d ORDER BY start_date LIMIT 1',
      { d: input.date },
    );
    if (later && addDays(later.start_date, -1) < end) end = addDays(later.start_date, -1);
    if (end < input.date) end = input.date;

    // Close the latest earlier cycle the day before this one starts. A salary that belongs to the
    // payday right after that cycle's own (on time, early or late) stretches it so no days fall
    // between cycles; after a longer gap (missed months) the old cycle is only shortened, never grown.
    const prev = get<{ id: number; start_date: string; end_date: string }>(
      'SELECT id, start_date, end_date FROM cycles WHERE start_date < :d ORDER BY start_date DESC LIMIT 1',
      { d: input.date },
    );
    if (prev) {
      const prevNext = paydayAfter(scheduledPaydayFor(prev.start_date, s.payday_day, s.payday_adjust), s.payday_day, s.payday_adjust);
      const adjacent = scheduled <= prevNext;
      if (adjacent || prev.end_date >= input.date)
        run('UPDATE cycles SET end_date = :end WHERE id = :id', { id: prev.id, end: addDays(input.date, -1) });
    }

    const cycleId = run(
      `INSERT INTO cycles (start_date, end_date, salary_amount, salary_currency, income_account_id, note, rates)
       VALUES (:start, :end, :amount, :cur, :acct, :note, :rates)`,
      {
        start: input.date,
        end,
        amount: plan.amount,
        cur: plan.currency,
        acct: input.account_id,
        note: input.note,
        rates: JSON.stringify(fx.snapshot()),
      },
    ).id;

    const salaryCat = get<{ id: number }>(
      `SELECT id FROM categories WHERE kind = 'income' AND name = 'Salary'`,
    );
    run(
      `INSERT INTO transactions (date, kind, account_id, amount, category_id, note, cycle_id)
       VALUES (:date, 'income', :acct, :amount, :cat, :note, :cycle)`,
      {
        date: input.date,
        acct: input.account_id,
        amount: plan.amount,
        cat: salaryCat?.id ?? null,
        note: input.note || 'Salary',
        cycle: cycleId,
      },
    );

    for (const l of plan.lines) {
      let txId: number | null = null;
      if (!l.stays_in_income_account) {
        txId = run(
          `INSERT INTO transactions (date, kind, account_id, amount, to_account_id, to_amount, note, cycle_id)
           VALUES (:date, 'transfer', :from, :amount, :to, :to_amount, :note, :cycle)`,
          {
            date: input.date,
            from: input.account_id,
            amount: l.amount,
            to: l.account_id,
            to_amount: l.to_amount,
            note: `Payday split: ${l.rule_name}`,
            cycle: cycleId,
          },
        ).id;
      }
      run(
        `INSERT INTO cycle_allocations (cycle_id, rule_id, rule_name, account_id, amount, to_amount, transaction_id)
         VALUES (:cycle, :rule, :name, :acct, :amount, :to_amount, :tx)`,
        {
          cycle: cycleId,
          rule: l.rule_id,
          name: l.rule_name,
          acct: l.account_id,
          amount: l.amount,
          to_amount: l.to_amount,
          tx: txId,
        },
      );
    }
    return cycleId;
  });
}

/**
 * Re-aligns the open (latest) cycle's end with the current payday settings: it ends the day before
 * the scheduled payday after the one it started on. Earlier cycles are closed by the next cycle's
 * start and are left alone. Run after the payday day/weekend rule changes, and on startup.
 */
export function syncOpenCycleEnd() {
  tx(() => {
    const c = get<{ id: number; start_date: string; end_date: string }>(
      'SELECT id, start_date, end_date FROM cycles ORDER BY start_date DESC LIMIT 1',
    );
    if (!c) return;
    const s = getSettings();
    const scheduled = scheduledPaydayFor(c.start_date, s.payday_day, s.payday_adjust);
    let end = addDays(paydayAfter(scheduled, s.payday_day, s.payday_adjust), -1);
    if (end < c.start_date) end = c.start_date;
    if (end !== c.end_date) run('UPDATE cycles SET end_date = :end WHERE id = :id', { id: c.id, end });
  });
}

/** Deletes a cycle with its generated salary + split transactions, and re-links neighbour dates. */
export function deleteCycle(id: number) {
  tx(() => {
    const c = get<Cycle>('SELECT * FROM cycles WHERE id = :id', { id });
    if (!c) throw notFound('Cycle');
    run('DELETE FROM cycles WHERE id = :id', { id });
    const prev = get<{ id: number }>(
      'SELECT id FROM cycles WHERE start_date < :d ORDER BY start_date DESC LIMIT 1',
      { d: c.start_date },
    );
    if (prev && c.end_date) run('UPDATE cycles SET end_date = :e WHERE id = :id', { e: c.end_date, id: prev.id });
  });
}

// ---------------------------------------------------------------- summaries

export interface Cycle {
  id: number;
  start_date: string;
  end_date: string;
  salary_amount: number;
  salary_currency: string;
  income_account_id: number;
  note: string | null;
  created_at: string;
  rates: string | null;
}

/** Cycle history with per-cycle spending, savings and the rate snapshot taken on payday. */
export function listCycles() {
  const fx = new Fx();
  const cycles = all<Cycle>('SELECT * FROM cycles ORDER BY start_date DESC');
  const spent = all<{ id: number; currency: string; total: number }>(`
    SELECT c.id, a.currency, SUM(t.amount) AS total
    FROM cycles c
    JOIN transactions t ON t.kind = 'expense' AND t.date >= c.start_date
      -- the open (latest) cycle has no end yet: same window as the dashboard
      AND (t.date <= c.end_date OR NOT EXISTS (SELECT 1 FROM cycles n WHERE n.start_date > c.start_date))
    JOIN accounts a ON a.id = t.account_id
    GROUP BY c.id, a.currency`);
  const saved = all<{ id: number; currency: string; total: number }>(`
    SELECT ca.cycle_id AS id, a.currency, SUM(ca.to_amount) AS total
    FROM cycle_allocations ca JOIN accounts a ON a.id = ca.account_id
    WHERE a.kind IN ('savings', 'investment')
    GROUP BY ca.cycle_id, a.currency`);
  const sum = (rows: typeof spent, id: number) =>
    Math.round(rows.filter((r) => r.id === id).reduce((s, r) => s + fx.toBase(r.total, r.currency), 0) * 100) / 100;
  return cycles.map((c) => {
    const { rates, ...rest } = c;
    return {
      ...rest,
      rates: rates ? (JSON.parse(rates) as ReturnType<Fx['snapshot']>) : null,
      salary_base: fx.toBase(c.salary_amount, c.salary_currency),
      spent_base: sum(spent, c.id),
      saved_base: sum(saved, c.id),
    };
  });
}

export function currentCycle(): Cycle | undefined {
  return get<Cycle>('SELECT * FROM cycles WHERE start_date <= :t ORDER BY start_date DESC LIMIT 1', { t: today() });
}

export function nextPayday() {
  const s = getSettings();
  const t = today();
  // A recorded cycle that covers today (e.g. after an early salary) decides when the next one is due.
  const c = currentCycle();
  const date = c && c.end_date >= t ? addDays(c.end_date, 1) : paydayOnOrAfter(t, s.payday_day, s.payday_adjust);
  const days = Math.round((Date.parse(date) - Date.parse(t)) / 86_400_000);
  return { today: t, date, days };
}

interface AccountLite {
  id: number;
  name: string;
  currency: string;
  color: string | null;
  kind: string;
}

interface SankeyNode {
  name: string;
  label: string;
  color?: string;
  /** Wallet nodes: balance at the end of the window, in the wallet's currency. */
  balance?: number;
  currency?: string;
}

export function cycleSummary(id: number) {
  const cycle = get<Cycle>('SELECT * FROM cycles WHERE id = :id', { id });
  if (!cycle) throw notFound('Cycle');
  const fx = new Fx();
  // The open (latest) cycle counts everything since its payday: until the next payday is recorded,
  // later-dated entries are still paid from this salary, and its end balances equal the live ones.
  const isOpen = !get('SELECT 1 FROM cycles WHERE start_date > :s', { s: cycle.start_date });
  const range = { s: cycle.start_date, e: isOpen ? '9999-12-31' : cycle.end_date };
  const t = today();

  const accounts = new Map(
    all<AccountLite>('SELECT id, name, currency, color, kind FROM accounts').map((a) => [a.id, a]),
  );
  const categories = new Map(
    all<{ id: number; name: string; color: string | null }>('SELECT id, name, color FROM categories').map((c) => [
      c.id,
      c,
    ]),
  );
  const allocs = all<{ rule_name: string; account_id: number; amount: number; to_amount: number }>(
    'SELECT rule_name, account_id, amount, to_amount FROM cycle_allocations WHERE cycle_id = :id ORDER BY id',
    { id },
  );
  const expenses = all<{ account_id: number; category_id: number | null; total: number }>(
    `SELECT account_id, category_id, SUM(amount) AS total FROM transactions
     WHERE kind = 'expense' AND date BETWEEN :s AND :e GROUP BY account_id, category_id`,
    range,
  );
  const otherIncome = all<{ account_id: number; total: number }>(
    `SELECT account_id, SUM(amount) AS total FROM transactions
     WHERE kind = 'income' AND date BETWEEN :s AND :e AND (cycle_id IS NULL OR cycle_id <> :id)
     GROUP BY account_id`,
    { ...range, id },
  );

  const acct = (aid: number): AccountLite =>
    accounts.get(aid) ?? { id: aid, name: `#${aid}`, currency: fx.base, color: null, kind: 'bank' };

  // --- budgets: one bar per funded account (rules targeting the same account are merged)
  interface Budget {
    account_id: number;
    account_name: string;
    kind: string;
    color: string | null;
    currency: string;
    labels: string[];
    allocated: number;
    spent: number;
  }
  const budgets = new Map<number, Budget>();
  const budgetFor = (aid: number) => {
    let b = budgets.get(aid);
    if (!b) {
      const a = acct(aid);
      b = {
        account_id: aid,
        account_name: a.name,
        kind: a.kind,
        color: a.color,
        currency: a.currency,
        labels: [],
        allocated: 0,
        spent: 0,
      };
      budgets.set(aid, b);
    }
    return b;
  };
  let allocatedSalaryCur = 0;
  for (const a of allocs) {
    const b = budgetFor(a.account_id);
    b.labels.push(a.rule_name);
    b.allocated += a.to_amount;
    allocatedSalaryCur += a.amount;
  }
  const unallocated = fx.round(cycle.salary_amount - allocatedSalaryCur, cycle.salary_currency);
  if (unallocated > 0) {
    const b = budgetFor(cycle.income_account_id);
    b.labels.push('Unallocated');
    b.allocated += fx.convert(unallocated, cycle.salary_currency, b.currency);
  }
  const spentByAcct = new Map<number, number>();
  for (const e of expenses) spentByAcct.set(e.account_id, (spentByAcct.get(e.account_id) ?? 0) + e.total);
  for (const b of budgets.values()) b.spent = spentByAcct.get(b.account_id) ?? 0;

  const budgetItems = [...budgets.values()].map((b) => {
    const allocated = fx.round(b.allocated, b.currency);
    const spent = fx.round(b.spent, b.currency);
    return {
      ...b,
      label: b.labels.join(' + '),
      allocated,
      spent,
      remaining: fx.round(allocated - spent, b.currency),
      base_allocated: fx.toBase(allocated, b.currency),
      base_spent: fx.toBase(spent, b.currency),
      ratio: allocated > 0 ? spent / allocated : spent > 0 ? Infinity : 0,
    };
  });

  // --- spending by category (base currency)
  const byCat = new Map<string, { category_id: number | null; name: string; color: string | null; base: number }>();
  for (const e of expenses) {
    const key = String(e.category_id ?? 'none');
    const c = e.category_id != null ? categories.get(e.category_id) : undefined;
    const row = byCat.get(key) ?? { category_id: e.category_id, name: c?.name ?? 'Uncategorised', color: c?.color ?? null, base: 0 };
    row.base += fx.toBase(e.total, acct(e.account_id).currency);
    byCat.set(key, row);
  }
  const byCategory = [...byCat.values()]
    .map((r) => ({ ...r, base: Math.round(r.base * 100) / 100 }))
    .sort((a, b) => b.base - a.base);

  // --- money flow (base currency). Left: what each wallet held when the cycle started, the salary and
  // other income. Middle: wallets, including transfers between them. Right: spending by category and
  // what is left in the wallets. Every wallet's inflow equals its outflow, and the "left" nodes add up
  // to the wallet balances at the end of the window — the live balances for the open cycle.
  interface SankeyLink {
    source: string;
    target: string;
    value: number;
    /** Same amount in the wallet's own currency, when that isn't the base currency. */
    native?: { amount: number; currency: string };
  }
  const nodes = new Map<string, SankeyNode>();
  const links: SankeyLink[] = [];
  const flowIn = new Map<number, number>();
  const flowOut = new Map<number, number>();
  const bump = (m: Map<number, number>, aid: number, v: number) => m.set(aid, (m.get(aid) ?? 0) + v);
  const node = (name: string, label: string, color?: string | null) => {
    if (!nodes.has(name)) nodes.set(name, { name, label, ...(color ? { color } : {}) });
    return name;
  };
  const walletNode = (aid: number) => {
    const a = acct(aid);
    return node(`acct:${aid}`, a.name, a.color);
  };
  const link = (source: string, target: string, value: number, cur?: string) => {
    const v = Math.round(value * 100) / 100;
    if (v <= 0) return;
    links.push({
      source,
      target,
      value: v,
      ...(cur && cur !== fx.base ? { native: { amount: fx.convert(value, fx.base, cur), currency: cur } } : {}),
    });
  };
  /** Money entering wallet `aid` from a source node, and leaving it to a destination node. */
  const into = (from: string, aid: number, v: number) => {
    if (v <= 0) return;
    link(from, walletNode(aid), v, acct(aid).currency);
    bump(flowIn, aid, v);
  };
  const outOf = (aid: number, to: string, v: number) => {
    if (v <= 0) return;
    link(walletNode(aid), to, v, acct(aid).currency);
    bump(flowOut, aid, v);
  };

  // Balance of every wallet at the start and at the end of the window, in its own currency.
  const balances = all<{ id: number; opening: number; ending: number; archived: number }>(
    `SELECT a.id, a.archived,
       a.opening_balance + COALESCE(SUM(CASE WHEN t.date < :s THEN t.delta END), 0) AS opening,
       a.opening_balance + COALESCE(SUM(CASE WHEN t.date <= :e THEN t.delta END), 0) AS ending
     FROM accounts a LEFT JOIN (
       SELECT account_id AS id, date, CASE WHEN kind = 'income' THEN amount ELSE -amount END AS delta FROM transactions
       UNION ALL
       SELECT to_account_id, date, to_amount FROM transactions WHERE kind = 'transfer'
     ) t ON t.id = a.id
     GROUP BY a.id`,
    range,
  );
  const salaryIn = all<{ account_id: number; total: number }>(
    `SELECT account_id, SUM(amount) AS total FROM transactions
     WHERE kind = 'income' AND cycle_id = :id AND date BETWEEN :s AND :e GROUP BY account_id`,
    { ...range, id },
  );
  const transfers = all<{ account_id: number; to_account_id: number; amount: number }>(
    `SELECT account_id, to_account_id, SUM(amount) AS amount FROM transactions
     WHERE kind = 'transfer' AND date BETWEEN :s AND :e GROUP BY account_id, to_account_id`,
    range,
  );

  for (const b of balances) {
    const v = fx.toBase(b.opening, acct(b.id).currency);
    if (v > 0) into(node('opening', 'Already in wallets', '#94a3b8'), b.id, v);
    else if (v < 0) outOf(b.id, node('prior-overdraft', 'Earlier overdraft', '#a3a3a3'), -v);
  }
  for (const s of salaryIn) into(node('salary', 'Salary', '#257de0'), s.account_id, fx.toBase(s.total, acct(s.account_id).currency));
  for (const o of otherIncome) into(node('other-income', 'Other income', '#008a17'), o.account_id, fx.toBase(o.total, acct(o.account_id).currency));

  // Transfers between wallets: net out opposite directions, then cancel any loop (A → B → C → A) so the
  // chart stays acyclic. Cancelling a loop takes the same amount in and out of each wallet on it, so
  // every wallet still balances.
  const moved = new Map<number, Map<number, number>>();
  const edge = (a: number, b: number) => moved.get(a)?.get(b) ?? 0;
  const setEdge = (a: number, b: number, v: number) => {
    if (!moved.has(a)) moved.set(a, new Map());
    if (v > 1e-9) moved.get(a)!.set(b, v);
    else moved.get(a)!.delete(b);
  };
  for (const t of transfers) {
    if (t.account_id === t.to_account_id) continue;
    const v = fx.toBase(t.amount, acct(t.account_id).currency);
    const back = edge(t.to_account_id, t.account_id);
    if (back >= v) setEdge(t.to_account_id, t.account_id, back - v);
    else {
      setEdge(t.to_account_id, t.account_id, 0);
      setEdge(t.account_id, t.to_account_id, edge(t.account_id, t.to_account_id) + v - back);
    }
  }
  const findLoop = (): number[] | null => {
    const state = new Map<number, 1 | 2>();
    const path: number[] = [];
    const dfs = (n: number): number[] | null => {
      state.set(n, 1);
      path.push(n);
      for (const m of moved.get(n)?.keys() ?? []) {
        if (state.get(m) === 1) return path.slice(path.indexOf(m));
        if (!state.has(m)) {
          const found = dfs(m);
          if (found) return found;
        }
      }
      path.pop();
      state.set(n, 2);
      return null;
    };
    for (const n of moved.keys()) if (!state.has(n)) {
      const found = dfs(n);
      if (found) return found;
    }
    return null;
  };
  for (let loop = findLoop(); loop; loop = findLoop()) {
    const pairs = loop.map((n, i) => [n, loop[(i + 1) % loop.length]] as const);
    const min = Math.min(...pairs.map(([a, b]) => edge(a, b)));
    for (const [a, b] of pairs) setEdge(a, b, edge(a, b) - min);
  }
  for (const [from, tos] of moved)
    for (const [to, v] of tos) {
      link(walletNode(from), walletNode(to), v, acct(from).currency);
      bump(flowOut, from, v);
      bump(flowIn, to, v);
    }

  for (const e of expenses) {
    const c = e.category_id != null ? categories.get(e.category_id) : undefined;
    outOf(
      e.account_id,
      node(`cat:${e.category_id ?? 'none'}`, c?.name ?? 'Uncategorised', c?.color ?? '#8a8a8a'),
      fx.toBase(e.total, acct(e.account_id).currency),
    );
  }

  // What is left, grouped like the Balances card: savings, spending wallets, and archived wallets.
  let inWalletsBase = 0;
  let spendableLeftBase = 0;
  for (const b of balances) {
    const a = acct(b.id);
    const v = fx.toBase(b.ending, a.currency);
    if (!b.archived) inWalletsBase += v;
    const saving = a.kind === 'savings' || a.kind === 'investment';
    if (!b.archived && !saving) spendableLeftBase += Math.max(0, v);
    if (v > 0) {
      const to = b.archived
        ? node('left:archived', 'In archived wallets', '#cbd5e1')
        : saving
          ? node('left:saved', 'In savings', '#6a4ce2')
          : node('left:spend', 'Left to spend', '#10b981');
      outOf(b.id, to, v);
    } else if (v < 0) into(node('overdrawn', 'Overdrawn', '#f43f5e'), b.id, -v);
  }
  // Transfers between currencies can gain or lose a little at the exchange rate: show it so each
  // wallet still balances.
  for (const aid of new Set([...flowIn.keys(), ...flowOut.keys()])) {
    const diff = (flowIn.get(aid) ?? 0) - (flowOut.get(aid) ?? 0);
    if (diff > 0.005) outOf(aid, node('fx', 'Exchange difference', '#a3a3a3'), diff);
    else if (diff < -0.005) into(node('fx', 'Exchange difference', '#a3a3a3'), aid, -diff);
  }
  const usedNodes = new Set(links.flatMap((l) => [l.source, l.target]));
  // Wallet nodes carry their end balance (native currency) for the chart's tooltip.
  for (const b of balances) {
    const n = nodes.get(`acct:${b.id}`);
    if (n) Object.assign(n, { balance: fx.round(b.ending, acct(b.id).currency), currency: acct(b.id).currency });
  }

  // --- totals & pacing
  const salaryBase = fx.toBase(cycle.salary_amount, cycle.salary_currency);
  // Income is what actually arrived in the wallets (the same figures the flow chart starts from).
  const salaryInBase = salaryIn.reduce((s, o) => s + fx.toBase(o.total, acct(o.account_id).currency), 0);
  const otherIncomeBase = otherIncome.reduce((s, o) => s + fx.toBase(o.total, acct(o.account_id).currency), 0);
  const expenseBase = byCategory.reduce((s, c) => s + c.base, 0);
  const daysTotal = Math.round((Date.parse(cycle.end_date) - Date.parse(cycle.start_date)) / 86_400_000) + 1;
  const daysElapsed = Math.min(daysTotal, Math.max(0, Math.round((Date.parse(t) - Date.parse(cycle.start_date)) / 86_400_000) + 1));
  const daysLeft = Math.max(0, daysTotal - daysElapsed + (t >= cycle.start_date && t <= cycle.end_date ? 1 : 0));
  // Still to spend = money really left in spending wallets (never more than they hold).
  const spendableRemainingBase = spendableLeftBase;

  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    cycle,
    base_currency: fx.base,
    is_open: isOpen,
    period: { today: t, days_total: daysTotal, days_elapsed: daysElapsed, days_left: daysLeft },
    salary: { amount: cycle.salary_amount, currency: cycle.salary_currency, base: salaryBase },
    unallocated: { amount: unallocated, currency: cycle.salary_currency },
    budgets: budgetItems.map((b) => ({ ...b, ratio: Number.isFinite(b.ratio) ? r2(b.ratio) : null })),
    by_category: byCategory,
    totals: {
      income_base: r2(salaryInBase + otherIncomeBase),
      expense_base: r2(expenseBase),
      net_base: r2(salaryInBase + otherIncomeBase - expenseBase),
      /** Balance of all active wallets at the end of the window: equals the Balances card for the open cycle. */
      in_wallets_base: r2(inWalletsBase),
      spendable_remaining_base: r2(spendableRemainingBase),
      safe_daily_base: daysLeft > 0 ? r2(spendableRemainingBase / daysLeft) : 0,
    },
    sankey: {
      nodes: [...nodes.values()].filter((n) => usedNodes.has(n.name)),
      links,
    },
  };
}
