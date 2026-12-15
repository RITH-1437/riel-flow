import type { FastifyInstance } from 'fastify';
import { get, run } from '../db/index.js';
import { conflict, idParam } from '../lib/http.js';
import { asObject, opt, req } from '../lib/validate.js';
import { getAccount, listAccounts } from '../services/accounts.js';
import { Fx } from '../services/currency.js';
import { getSettings } from '../services/settings.js';

const KINDS = ['bank', 'cash', 'savings', 'wallet', 'investment'] as const;

function read(b: Record<string, unknown>) {
  return {
    name: req.string(b, 'name', 60),
    currency: req.string(b, 'currency', 6).toUpperCase(),
    kind: opt.oneOf(b, 'kind', KINDS) ?? 'bank',
    opening_balance: opt.number(b, 'opening_balance') ?? 0,
    color: opt.string(b, 'color', 20) ?? null,
    archived: opt.bool(b, 'archived') ?? false,
    sort_order: opt.number(b, 'sort_order', { integer: true }) ?? 0,
  };
}

export default async function accountRoutes(app: FastifyInstance) {
  app.get('/accounts', async () => {
    const fx = new Fx();
    return listAccounts().map((a) => ({ ...a, base_balance: fx.toBase(a.balance, a.currency) }));
  });

  app.get('/accounts/:id', async (r) => getAccount(idParam(r.params)));

  app.post('/accounts', async (r, reply) => {
    const a = read(asObject(r.body));
    new Fx().currency(a.currency); // validates currency
    const id = run(
      `INSERT INTO accounts (name, currency, kind, opening_balance, color, archived, sort_order)
       VALUES (:name, :currency, :kind, :opening_balance, :color, :archived, :sort_order)`,
      a,
    ).id;
    reply.code(201);
    return getAccount(id);
  });

  app.put('/accounts/:id', async (r) => {
    const id = idParam(r.params);
    const existing = getAccount(id);
    const a = read({ ...existing, ...asObject(r.body) });
    new Fx().currency(a.currency);
    if (a.currency !== existing.currency) {
      const used = get('SELECT 1 FROM transactions WHERE account_id = :id OR to_account_id = :id LIMIT 1', { id });
      if (used) throw conflict('Cannot change the currency of an account that already has transactions');
    }
    run(
      `UPDATE accounts SET name = :name, currency = :currency, kind = :kind, opening_balance = :opening_balance,
       color = :color, archived = :archived, sort_order = :sort_order WHERE id = :id`,
      { ...a, id },
    );
    return getAccount(id);
  });

  app.delete('/accounts/:id', async (r, reply) => {
    const id = idParam(r.params);
    getAccount(id);
    if (getSettings().default_income_account_id === id)
      throw conflict('This is your salary wallet — pick another salary wallet in Settings first.');
    if (
      get(
        `SELECT 1 FROM transactions WHERE account_id = :id OR to_account_id = :id
         UNION ALL SELECT 1 FROM allocation_rules WHERE target_account_id = :id
         UNION ALL SELECT 1 FROM cycles WHERE income_account_id = :id
         UNION ALL SELECT 1 FROM cycle_allocations WHERE account_id = :id LIMIT 1`,
        { id },
      )
    )
      throw conflict('This wallet is still used by transactions or rules — archive it instead.');
    run('DELETE FROM accounts WHERE id = :id', { id });
    reply.code(204);
  });
}
