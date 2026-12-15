import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { all, db, run, tx } from '../db/index.js';
import { today } from '../lib/dates.js';
import { badRequest, HttpError } from '../lib/http.js';
import { asObject } from '../lib/validate.js';
import { updateSettings } from '../services/settings.js';

const stamp = (kind: 'sqlite' | 'json') =>
  updateSettings({ last_backup_at: new Date().toISOString(), last_backup_kind: kind });

/** Parent tables first (insert order); delete in reverse. */
const TABLES = ['settings', 'currencies', 'accounts', 'categories', 'allocation_rules', 'cycles', 'transactions', 'cycle_allocations'];

export default async function backupRoutes(app: FastifyInstance) {
  /** Consistent point-in-time copy of the live WAL database. */
  app.get('/backup/sqlite', async (_r, reply) => {
    const file = path.join(os.tmpdir(), `finance-backup-${process.pid}-${Date.now()}.db`);
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const buf = await fs.promises.readFile(file);
    await fs.promises.unlink(file).catch(() => {});
    stamp('sqlite');
    reply.header('Content-Type', 'application/vnd.sqlite3');
    reply.header('Content-Disposition', `attachment; filename="finance-${today()}.db"`);
    return reply.send(buf);
  });

  app.get('/backup/json', async (_r, reply) => {
    const data: Record<string, unknown[]> = {};
    for (const t of TABLES) data[t] = all(`SELECT * FROM ${t}`);
    stamp('json');
    reply.header('Content-Disposition', `attachment; filename="finance-${today()}.json"`);
    return { app: 'salary-flow', version: 1, exported_at: new Date().toISOString(), data };
  });

  /** Replaces ALL data with the contents of a JSON export. */
  app.post('/backup/restore', async (r) => {
    const body = (r.body && typeof r.body === 'object' ? r.body : {}) as Record<string, unknown>;
    const data = body.data as Record<string, unknown> | undefined;
    if (body.app !== 'salary-flow' || !data || typeof data !== 'object') throw badRequest('Not a salary-flow JSON export');
    // A restore replaces everything, so a partial file would silently wipe the missing tables.
    const absent = TABLES.filter((t) => !Array.isArray(data[t]));
    if (absent.length)
      throw badRequest(`Incomplete backup: missing ${absent.join(', ')}. Nothing was changed. Use a full JSON export.`);

    const counts: Record<string, number> = {};
    try {
      tx(() => {
        for (const t of [...TABLES].reverse()) run(`DELETE FROM ${t}`);
        for (const t of TABLES) {
          const rows = data[t] as unknown[];
          const cols = new Set(all<{ name: string }>(`SELECT name FROM pragma_table_info('${t}')`).map((c) => c.name));
          for (const row of rows) {
            const o = asObject(row);
            const keys = Object.keys(o).filter((k) => cols.has(k));
            if (!keys.length) continue;
            const sql = `INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map((k) => `:${k}`).join(', ')})`;
            db.prepare(sql).run(Object.fromEntries(keys.map((k) => [k, o[k] as string | number | null])));
          }
          counts[t] = rows.length;
        }
        const bad = all('PRAGMA foreign_key_check');
        if (bad.length) throw badRequest(`Restore aborted: ${bad.length} broken foreign key reference(s)`);
        updateSettings({ last_restore_at: new Date().toISOString() });
      });
    } catch (e) {
      // Broken references, bad rows or constraint failures: the transaction rolled back.
      // (TypeError: a value SQLite can't bind, e.g. a nested object.)
      if (e instanceof HttpError || e instanceof TypeError || (e as { code?: string }).code === 'ERR_SQLITE_ERROR')
        throw badRequest("This backup file doesn't match — nothing was changed.");
      throw e;
    }
    return { restored: counts };
  });
}
