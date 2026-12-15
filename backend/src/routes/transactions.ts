import type { FastifyInstance } from 'fastify';
import { all, get, run } from '../db/index.js';
import { today } from '../lib/dates.js';
import { badRequest, conflict, idParam, notFound } from '../lib/http.js';
import { asObject, opt, req, type Obj } from '../lib/validate.js';
import { getAccount } from '../services/accounts.js';
import { Fx } from '../services/currency.js';

const KINDS = ['income', 'expense', 'transfer'] as const;

/** Payday-generated rows feed the cycle figures; only cosmetic fields (category, note) may change. */
const PAYDAY_LOCKED = ['kind', 'date', 'account_id', 'amount', 'to_account_id', 'to_amount'] as const;
/** True if the body tries to change a locked field of a payday row. Amounts compare with a tolerance
 * (not re-rounded) so a later change to a currency's decimals can't cause false conflicts. */
function changesLocked(body: Obj, existing: Obj): boolean {
  return PAYDAY_LOCKED.some((k) => {
    if (!(k in body)) return false;
    const a = body[k] ?? null;
    const b = existing[k] ?? null;
    if (k === 'amount' || k === 'to_amount') {
      if (a === null || b === null) return a !== b;
      return Math.abs(Number(a) - Number(b)) > 1e-6 * Math.max(1, Math.abs(Number(b)));
    }
    if (k === 'account_id' || k === 'to_account_id') return Number(a ?? 0) !== Number(b ?? 0);
    return String(a) !== String(b);
  });
}
const PAYDAY_LOCKED_MSG =
  'This was created by a payday. To change it, delete that payday on the Payday page and record it again.';

export const TX_SELECT = `
  SELECT t.*,
    a.name AS account_name, a.currency AS currency,
    ta.name AS to_account_name, ta.currency AS to_currency,
    c.name AS category_name, c.color AS category_color
  FROM transactions t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN accounts ta ON ta.id = t.to_account_id
  LEFT JOIN categories c ON c.id = t.category_id`;

function read(b: Obj) {
  const kind = req.oneOf(b, 'kind', KINDS);
  const account_id = req.number(b, 'account_id', { integer: true, positive: true });
  const from = getAccount(account_id);
  const fx = new Fx();
  const amount = fx.round(req.number(b, 'amount', { positive: true }), from.currency);
  if (amount <= 0) throw badRequest('"amount" rounds to zero in this currency');

  let to_account_id: number | null = null;
  let to_amount: number | null = null;
  let category_id: number | null = null;

  if (kind === 'transfer') {
    to_account_id = req.number(b, 'to_account_id', { integer: true, positive: true });
    if (to_account_id === account_id) throw badRequest('Cannot transfer to the same account');
    const to = getAccount(to_account_id);
    const given = opt.number(b, 'to_amount', { positive: true });
    to_amount = given !== undefined ? fx.round(given, to.currency) : fx.convert(amount, from.currency, to.currency);
  } else {
    category_id = opt.number(b, 'category_id', { integer: true, positive: true }) ?? null;
    if (category_id) {
      const c = get<{ kind: string }>('SELECT kind FROM categories WHERE id = :id', { id: category_id });
      if (!c) throw badRequest('Unknown category');
      if (c.kind !== kind) throw badRequest(`Category is for ${c.kind}, not ${kind}`);
    }
  }

  return {
    date: opt.date(b, 'date') ?? today(),
    kind,
    account_id,
    amount,
    to_account_id,
    to_amount,
    category_id,
    note: opt.string(b, 'note', 500) ?? null,
  };
}

function buildFilter(q: Record<string, string | undefined>) {
  const where: string[] = [];
  const p: Record<string, unknown> = {};
  if (q.from) (where.push('t.date >= :from'), (p.from = q.from));
  if (q.to) (where.push('t.date <= :to'), (p.to = q.to));
  if (q.kind) (where.push('t.kind = :kind'), (p.kind = q.kind));
  if (q.account_id)
    (where.push('(t.account_id = :account_id OR t.to_account_id = :account_id)'), (p.account_id = Number(q.account_id)));
  if (q.category_id)
    q.category_id === 'none'
      ? where.push('t.category_id IS NULL AND t.kind <> \'transfer\'')
      : (where.push('t.category_id = :category_id'), (p.category_id = Number(q.category_id)));
  if (q.cycle_id) {
    const c = get<{ start_date: string; end_date: string }>('SELECT start_date, end_date FROM cycles WHERE id = :id', {
      id: Number(q.cycle_id),
    });
    if (c) (where.push('t.date BETWEEN :cs AND :ce'), (p.cs = c.start_date), (p.ce = c.end_date));
    else where.push('0'); // unknown cycle: match nothing rather than everything
  }
  if (q.q) (where.push('(t.note LIKE :q OR c.name LIKE :q OR a.name LIKE :q)'), (p.q = `%${q.q}%`));
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', p };
}

export default async function transactionRoutes(app: FastifyInstance) {
  app.get('/transactions', async (r) => {
    const q = r.query as Record<string, string | undefined>;
    const { sql, p } = buildFilter(q);
    const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 1000);
    const offset = Math.max(Number(q.offset) || 0, 0);
    const items = all(`${TX_SELECT} ${sql} ORDER BY t.date DESC, t.id DESC LIMIT :limit OFFSET :offset`, {
      ...p,
      limit,
      offset,
    });
    const fx = new Fx();
    const totals = all<{ kind: string; currency: string; total: number }>(
      `SELECT t.kind, a.currency, SUM(t.amount) AS total FROM transactions t
       JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
       ${sql} GROUP BY t.kind, a.currency`,
      p,
    );
    const sum = (k: string) => totals.filter((t) => t.kind === k).reduce((s, t) => s + fx.toBase(t.total, t.currency), 0);
    const count = get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM transactions t JOIN accounts a ON a.id = t.account_id
       LEFT JOIN categories c ON c.id = t.category_id ${sql}`,
      p,
    )!.n;
    return {
      items,
      count,
      limit,
      offset,
      totals: { base_currency: fx.base, income: Math.round(sum('income') * 100) / 100, expense: Math.round(sum('expense') * 100) / 100 },
    };
  });

  app.get('/transactions/:id', async (r) => {
    const t = get(`${TX_SELECT} WHERE t.id = :id`, { id: idParam(r.params) });
    if (!t) throw notFound('Transaction');
    return t;
  });

  app.post('/transactions', async (r, reply) => {
    const t = read(asObject(r.body));
    const id = run(
      `INSERT INTO transactions (date, kind, account_id, amount, to_account_id, to_amount, category_id, note)
       VALUES (:date, :kind, :account_id, :amount, :to_account_id, :to_amount, :category_id, :note)`,
      t,
    ).id;
    reply.code(201);
    return get(`${TX_SELECT} WHERE t.id = :id`, { id });
  });

  app.put('/transactions/:id', async (r) => {
    const id = idParam(r.params);
    const existing = get<Obj>('SELECT * FROM transactions WHERE id = :id', { id });
    if (!existing) throw notFound('Transaction');
    const body = asObject(r.body);
    // Re-derive to_amount from the new amount unless the client sent one explicitly.
    if (existing.cycle_id == null && !('to_amount' in body) && ('amount' in body || 'account_id' in body || 'to_account_id' in body))
      existing.to_amount = null;
    if (existing.cycle_id != null && changesLocked(body, existing)) throw conflict(PAYDAY_LOCKED_MSG);
    const t = read({ ...existing, ...body });
    // Payday rows keep their stored money fields exactly (read() may re-round them).
    if (existing.cycle_id != null) for (const k of PAYDAY_LOCKED) (t as Record<string, unknown>)[k] = existing[k];
    run(
      `UPDATE transactions SET date = :date, kind = :kind, account_id = :account_id, amount = :amount,
       to_account_id = :to_account_id, to_amount = :to_amount, category_id = :category_id, note = :note
       WHERE id = :id`,
      { ...t, id },
    );
    return get(`${TX_SELECT} WHERE t.id = :id`, { id });
  });

  app.delete('/transactions/:id', async (r, reply) => {
    const id = idParam(r.params);
    const existing = get<{ cycle_id: number | null }>('SELECT cycle_id FROM transactions WHERE id = :id', { id });
    if (!existing) throw notFound('Transaction');
    if (existing.cycle_id != null) throw conflict(PAYDAY_LOCKED_MSG);
    run('DELETE FROM transactions WHERE id = :id', { id });
    reply.code(204);
  });

  app.get('/transactions.csv', async (r, reply) => {
    const { sql, p } = buildFilter(r.query as Record<string, string | undefined>);
    const rows = all<Record<string, unknown>>(`${TX_SELECT} ${sql} ORDER BY t.date, t.id`, p);
    const cols = ['id', 'date', 'kind', 'account_name', 'amount', 'currency', 'to_account_name', 'to_amount', 'to_currency', 'category_name', 'note'];
    const esc = (v: unknown) => {
      const s = v == null ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [cols.join(','), ...rows.map((row) => cols.map((c) => esc(row[c])).join(','))].join('\n');
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="transactions-${today()}.csv"`);
    return csv;
  });
}
