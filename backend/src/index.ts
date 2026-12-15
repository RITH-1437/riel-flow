import Fastify from 'fastify';
import { closeDb, DB_PATH, initDb } from './db/index.js';
import { syncOpenCycleEnd } from './services/payday.js';
import { HttpError } from './lib/http.js';
import accountRoutes from './routes/accounts.js';
import backupRoutes from './routes/backup.js';
import cycleRoutes from './routes/cycles.js';
import ruleRoutes from './routes/rules.js';
import settingsRoutes from './routes/settings.js';
import transactionRoutes from './routes/transactions.js';

initDb();
// Keep the open pay cycle in step with the payday setting (fixes cycles made under an older one).
syncOpenCycleEnd();

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  bodyLimit: 50 * 1024 * 1024,
});

app.setErrorHandler((err: Error & { statusCode?: number; code?: string; errstr?: string }, req, reply) => {
  if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
  if (err.code === 'ERR_SQLITE_ERROR') {
    const msg = err.message;
    if (/FOREIGN KEY/i.test(msg))
      return reply.code(409).send({ error: 'This is still used by other data — remove what uses it first.' });
    if (/UNIQUE/i.test(msg)) return reply.code(409).send({ error: 'A record with that name already exists.' });
    if (/CHECK/i.test(msg)) return reply.code(400).send({ error: `Invalid value: ${msg}` });
  }
  if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
  req.log.error(err);
  return reply.code(500).send({ error: 'Internal server error' });
});

app.get('/api/health', async () => ({ ok: true, db: DB_PATH }));

await app.register(
  async (api) => {
    await api.register(settingsRoutes);
    await api.register(accountRoutes);
    await api.register(ruleRoutes);
    await api.register(transactionRoutes);
    await api.register(cycleRoutes);
    await api.register(backupRoutes);
  },
  { prefix: '/api' },
);

const shutdown = async () => {
  await app.close();
  closeDb();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ host: process.env.HOST ?? '0.0.0.0', port: Number(process.env.PORT ?? 3000) });
app.log.info(`Database: ${DB_PATH}`);
