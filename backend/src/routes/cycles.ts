import type { FastifyInstance } from 'fastify';
import { idParam } from '../lib/http.js';
import { today } from '../lib/dates.js';
import { asObject, opt, req } from '../lib/validate.js';
import { Fx } from '../services/currency.js';
import { listAccounts } from '../services/accounts.js';
import { all } from '../db/index.js';
import { TX_SELECT } from './transactions.js';
import {
  currentCycle,
  cycleSummary,
  deleteCycle,
  listCycles,
  nextPayday,
  planSplit,
  runPayday,
} from '../services/payday.js';

export default async function cycleRoutes(app: FastifyInstance) {
  app.get('/cycles', async () => listCycles());

  app.get('/cycles/current', async () => {
    const c = currentCycle();
    return c ? cycleSummary(c.id) : null;
  });

  app.get('/cycles/:id', async (r) => cycleSummary(idParam(r.params)));

  /** Dry-run the payday split without writing anything. */
  app.post('/payday/preview', async (r) => {
    const b = asObject(r.body);
    return planSplit(
      req.number(b, 'amount', { positive: true }),
      req.number(b, 'account_id', { integer: true, positive: true }),
    );
  });

  /** Record payday: salary income + automatic split transfers + new cycle. */
  app.post('/payday', async (r, reply) => {
    const b = asObject(r.body);
    const id = runPayday({
      date: opt.date(b, 'date') ?? today(),
      amount: req.number(b, 'amount', { positive: true }),
      account_id: req.number(b, 'account_id', { integer: true, positive: true }),
      note: opt.string(b, 'note', 200),
    });
    reply.code(201);
    return cycleSummary(id);
  });

  app.delete('/cycles/:id', async (r, reply) => {
    deleteCycle(idParam(r.params));
    reply.code(204);
  });

  /** Everything the dashboard needs in one round trip. */
  app.get('/dashboard', async () => {
    const fx = new Fx();
    const accounts = listAccounts()
      .filter((a) => !a.archived)
      .map((a) => ({ ...a, base_balance: fx.toBase(a.balance, a.currency) }));
    const c = currentCycle();
    return {
      base_currency: fx.base,
      payday: nextPayday(),
      accounts,
      net_worth_base: Math.round(accounts.reduce((s, a) => s + a.base_balance, 0) * 100) / 100,
      cycle: c ? cycleSummary(c.id) : null,
      recent: all(`${TX_SELECT} ORDER BY t.date DESC, t.id DESC LIMIT 8`),
    };
  });
}
