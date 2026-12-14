import type { FastifyInstance } from 'fastify';
import { all, get, run, tx } from '../db/index.js';
import { badRequest, idParam, notFound } from '../lib/http.js';
import { asObject, opt, req } from '../lib/validate.js';
import { getAccount } from '../services/accounts.js';
import { Fx } from '../services/currency.js';

const LIST_SQL = `
  SELECT r.*, a.name AS account_name, a.currency AS account_currency
  FROM allocation_rules r JOIN accounts a ON a.id = r.target_account_id`;

function read(b: Record<string, unknown>) {
  const method = req.oneOf(b, 'method', ['fixed', 'percent'] as const);
  const value = req.number(b, 'value', { min: 0, ...(method === 'percent' ? { max: 100 } : {}) });
  const target_account_id = req.number(b, 'target_account_id', { integer: true, positive: true });
  const account = getAccount(target_account_id);
  const currency = method === 'fixed' ? (opt.string(b, 'currency', 6)?.toUpperCase() ?? account.currency) : null;
  if (currency) new Fx().currency(currency);
  return {
    name: req.string(b, 'name', 80),
    method,
    value,
    currency,
    target_account_id,
    sort_order: opt.number(b, 'sort_order', { integer: true }) ?? 0,
    active: opt.bool(b, 'active') ?? true,
  };
}

export default async function ruleRoutes(app: FastifyInstance) {
  app.get('/rules', async () => all(`${LIST_SQL} ORDER BY r.sort_order, r.id`));

  app.post('/rules', async (r, reply) => {
    const body = asObject(r.body);
    if (body.sort_order === undefined) {
      const m = get<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM allocation_rules');
      body.sort_order = (m?.m ?? -1) + 1;
    }
    const rule = read(body);
    const id = run(
      `INSERT INTO allocation_rules (name, method, value, currency, target_account_id, sort_order, active)
       VALUES (:name, :method, :value, :currency, :target_account_id, :sort_order, :active)`,
      rule,
    ).id;
    reply.code(201);
    return get(`${LIST_SQL} WHERE r.id = :id`, { id });
  });

  app.put('/rules/order', async (r) => {
    const ids = asObject(r.body).ids;
    if (!Array.isArray(ids) || !ids.every((x) => Number.isInteger(x))) throw badRequest('"ids" must be an array of rule ids');
    tx(() => ids.forEach((id, i) => run('UPDATE allocation_rules SET sort_order = :i WHERE id = :id', { i, id })));
    return all(`${LIST_SQL} ORDER BY r.sort_order, r.id`);
  });

  app.put('/rules/:id', async (r) => {
    const id = idParam(r.params);
    const existing = get<Record<string, unknown>>('SELECT * FROM allocation_rules WHERE id = :id', { id });
    if (!existing) throw notFound('Rule');
    const rule = read({ ...existing, ...asObject(r.body) });
    run(
      `UPDATE allocation_rules SET name = :name, method = :method, value = :value, currency = :currency,
       target_account_id = :target_account_id, sort_order = :sort_order, active = :active WHERE id = :id`,
      { ...rule, id },
    );
    return get(`${LIST_SQL} WHERE r.id = :id`, { id });
  });

  app.delete('/rules/:id', async (r, reply) => {
    const id = idParam(r.params);
    if (!run('DELETE FROM allocation_rules WHERE id = :id', { id }).changes) throw notFound('Rule');
    reply.code(204);
  });
}
