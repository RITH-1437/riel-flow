import type { FastifyInstance } from 'fastify';
import { all, get, run, tx } from '../db/index.js';
import { badRequest, conflict, notFound } from '../lib/http.js';
import { asObject, opt, req } from '../lib/validate.js';
import { listCurrencies } from '../services/currency.js';
import { syncOpenCycleEnd } from '../services/payday.js';
import { getSettings, updateSettings } from '../services/settings.js';

const ADJUST = ['none', 'previous_business_day', 'next_business_day'] as const;

export default async function settingsRoutes(app: FastifyInstance) {
  app.get('/settings', async () => getSettings());

  app.put('/settings', async (r) => {
    const b = asObject(r.body);
    const income = b.default_income_account_id;
    return tx(() => {
      const before = getSettings();
      const after = updateSettings({
      base_currency: opt.string(b, 'base_currency', 6)?.toUpperCase(),
      payday_day: opt.number(b, 'payday_day', { integer: true, min: 1, max: 31 }),
      payday_adjust: opt.oneOf(b, 'payday_adjust', ADJUST),
      default_salary_amount: opt.number(b, 'default_salary_amount', { min: 0 }),
      default_income_account_id:
        income === null ? null : opt.number(b, 'default_income_account_id', { integer: true, positive: true }),
      });
      // A new payday day or weekend rule moves the open cycle's end, so the countdown follows it.
      if (after.payday_day !== before.payday_day || after.payday_adjust !== before.payday_adjust) syncOpenCycleEnd();
      return after;
    });
  });

  // ---- currencies
  app.get('/currencies', async () => listCurrencies());

  const readCurrency = (b: Record<string, unknown>) => ({
    code: req.string(b, 'code', 6).toUpperCase(),
    name: req.string(b, 'name', 60),
    symbol: req.string(b, 'symbol', 6),
    decimals: opt.number(b, 'decimals', { integer: true, min: 0, max: 4 }) ?? 2,
    per_base: req.number(b, 'per_base', { positive: true }),
  });

  app.post('/currencies', async (r, reply) => {
    const c = readCurrency(asObject(r.body));
    if (get('SELECT 1 FROM currencies WHERE code = :code', c)) throw conflict(`Currency ${c.code} already exists`);
    run('INSERT INTO currencies (code, name, symbol, decimals, per_base) VALUES (:code, :name, :symbol, :decimals, :per_base)', c);
    reply.code(201);
    return c;
  });

  app.put('/currencies/:code', async (r) => {
    const code = (r.params as { code: string }).code.toUpperCase();
    const existing = get<Record<string, unknown>>('SELECT * FROM currencies WHERE code = :code', { code });
    if (!existing) throw notFound('Currency');
    const c = readCurrency({ ...existing, ...asObject(r.body), code });
    if (code === getSettings().base_currency && c.per_base !== 1)
      throw badRequest('The base currency rate is always 1. Change the base currency in settings instead.');
    run('UPDATE currencies SET name = :name, symbol = :symbol, decimals = :decimals, per_base = :per_base WHERE code = :code', c);
    return c;
  });

  app.delete('/currencies/:code', async (r, reply) => {
    const code = (r.params as { code: string }).code.toUpperCase();
    if (code === getSettings().base_currency) throw badRequest('Cannot delete the base currency');
    if (
      get(
        `SELECT 1 FROM accounts WHERE currency = :code UNION ALL SELECT 1 FROM allocation_rules WHERE currency = :code
         UNION ALL SELECT 1 FROM cycles WHERE salary_currency = :code LIMIT 1`,
        { code },
      )
    )
      throw conflict(`${code} is still used by a wallet, rule or past payday — remove what uses it first.`);
    tx(() => {
      if (!run('DELETE FROM currencies WHERE code = :code', { code }).changes) throw notFound('Currency');
    });
    reply.code(204);
  });

  // ---- categories
  app.get('/categories', async () => all('SELECT * FROM categories ORDER BY kind DESC, name'));

  const readCategory = (b: Record<string, unknown>) => ({
    name: req.string(b, 'name', 60),
    kind: req.oneOf(b, 'kind', ['expense', 'income'] as const),
    color: opt.string(b, 'color', 20) ?? null,
  });

  app.post('/categories', async (r, reply) => {
    const c = readCategory(asObject(r.body));
    const id = run('INSERT INTO categories (name, kind, color) VALUES (:name, :kind, :color)', c).id;
    reply.code(201);
    return get('SELECT * FROM categories WHERE id = :id', { id });
  });

  app.put('/categories/:id', async (r) => {
    const id = Number((r.params as { id: string }).id);
    const existing = get<Record<string, unknown>>('SELECT * FROM categories WHERE id = :id', { id });
    if (!existing) throw notFound('Category');
    const c = readCategory({ ...existing, ...asObject(r.body) });
    if (c.kind !== existing.kind && get('SELECT 1 FROM transactions WHERE category_id = :id LIMIT 1', { id }))
      throw conflict(
        `This category is already used by ${existing.kind} transactions, so it can't become ${c.kind}. Add a new ${c.kind} category instead.`,
      );
    run('UPDATE categories SET name = :name, kind = :kind, color = :color WHERE id = :id', { ...c, id });
    return get('SELECT * FROM categories WHERE id = :id', { id });
  });

  app.delete('/categories/:id', async (r, reply) => {
    const id = Number((r.params as { id: string }).id);
    if (!run('DELETE FROM categories WHERE id = :id', { id }).changes) throw notFound('Category');
    reply.code(204);
  });
}
