import { DatabaseSync, type StatementSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { migrate } from './migrations.js';
import { seed } from './seed.js';

/**
 * Running from source (`npm run dev` via tsx) uses its own dev database, so a dev server can never
 * share a file with the Docker/production backend (SQLite WAL can't be shared across Windows and
 * WSL/Docker). The compiled build (dist/) uses finance.db. DB_PATH always wins.
 */
export const IS_DEV_BUILD = /[\\/]src[\\/]db[\\/]index\.ts$/.test(new URL(import.meta.url).pathname);
export const DB_PATH = path.resolve(
  process.env.DB_PATH ?? path.join(process.cwd(), '..', 'data', IS_DEV_BUILD ? 'finance.dev.db' : 'finance.db'),
);

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
`);

type Param = string | number | bigint | null | Uint8Array;
interface Prepared {
  stmt: StatementSync;
  names: string[];
}

const cache = new Map<string, Prepared>();
const NAME_RE = /(?<![:\w]):([A-Za-z_]\w*)/g;

function prepare(sql: string): Prepared {
  let p = cache.get(sql);
  if (!p) {
    p = { stmt: db.prepare(sql), names: [...new Set([...sql.matchAll(NAME_RE)].map((m) => m[1]))] };
    cache.set(sql, p);
  }
  return p;
}

/** node:sqlite rejects unknown named params and booleans/undefined; pass only what the SQL uses. */
function bind(p: Prepared, params: Record<string, unknown>): Record<string, Param> {
  const out: Record<string, Param> = {};
  for (const n of p.names) {
    const v = params[n];
    out[n] = v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : (v as Param);
  }
  return out;
}

export function all<T>(sql: string, params: Record<string, unknown> = {}): T[] {
  const p = prepare(sql);
  return p.stmt.all(bind(p, params)) as T[];
}

export function get<T>(sql: string, params: Record<string, unknown> = {}): T | undefined {
  const p = prepare(sql);
  return p.stmt.get(bind(p, params)) as T | undefined;
}

export function run(sql: string, params: Record<string, unknown> = {}) {
  const p = prepare(sql);
  const r = p.stmt.run(bind(p, params));
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
}

let depth = 0;
/** Run fn inside a transaction (nested calls use savepoints). */
export function tx<T>(fn: () => T): T {
  const outer = depth === 0;
  const sp = `sp${depth}`;
  db.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
  depth++;
  try {
    const r = fn();
    db.exec(outer ? 'COMMIT' : `RELEASE ${sp}`);
    return r;
  } catch (e) {
    try {
      db.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    } catch {
      // Already rolled back (e.g. SQLite aborted the transaction); keep the original error.
    }
    throw e;
  } finally {
    depth--;
  }
}

export function initDb() {
  migrate(db);
  seed();
}

export function closeDb() {
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally {
    db.close();
  }
}
