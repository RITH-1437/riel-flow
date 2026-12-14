import type { DatabaseSync } from 'node:sqlite';

/** Append-only list. Index + 1 == PRAGMA user_version after it runs. */
const migrations: string[] = [
  /* 1: initial schema */ `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE currencies (
    code     TEXT PRIMARY KEY CHECK (length(code) BETWEEN 2 AND 6),
    name     TEXT NOT NULL,
    symbol   TEXT NOT NULL,
    decimals INTEGER NOT NULL DEFAULT 2 CHECK (decimals BETWEEN 0 AND 4),
    per_base REAL NOT NULL CHECK (per_base > 0)   -- units of this currency per 1 unit of base currency
  );

  CREATE TABLE accounts (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL UNIQUE COLLATE NOCASE,
    currency        TEXT NOT NULL REFERENCES currencies(code) ON UPDATE CASCADE,
    kind            TEXT NOT NULL DEFAULT 'bank'
                    CHECK (kind IN ('bank','cash','savings','wallet','investment')),
    opening_balance REAL NOT NULL DEFAULT 0,
    color           TEXT,
    archived        INTEGER NOT NULL DEFAULT 0,
    sort_order      INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE categories (
    id    INTEGER PRIMARY KEY,
    name  TEXT NOT NULL COLLATE NOCASE,
    kind  TEXT NOT NULL CHECK (kind IN ('expense','income')),
    color TEXT,
    UNIQUE (name, kind)
  );

  CREATE TABLE allocation_rules (
    id                INTEGER PRIMARY KEY,
    name              TEXT NOT NULL,
    method            TEXT NOT NULL CHECK (method IN ('fixed','percent')),
    value             REAL NOT NULL CHECK (value >= 0),
    currency          TEXT REFERENCES currencies(code) ON UPDATE CASCADE,
    target_account_id INTEGER NOT NULL REFERENCES accounts(id),
    sort_order        INTEGER NOT NULL DEFAULT 0,
    active            INTEGER NOT NULL DEFAULT 1,
    CHECK (method = 'fixed' OR value <= 100)
  );

  CREATE TABLE cycles (
    id                INTEGER PRIMARY KEY,
    start_date        TEXT NOT NULL UNIQUE,
    end_date          TEXT NOT NULL,
    salary_amount     REAL NOT NULL CHECK (salary_amount > 0),
    salary_currency   TEXT NOT NULL REFERENCES currencies(code) ON UPDATE CASCADE,
    income_account_id INTEGER NOT NULL REFERENCES accounts(id),
    note              TEXT,
    created_at        TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (end_date >= start_date)
  );

  CREATE TABLE transactions (
    id            INTEGER PRIMARY KEY,
    date          TEXT NOT NULL,
    kind          TEXT NOT NULL CHECK (kind IN ('income','expense','transfer')),
    account_id    INTEGER NOT NULL REFERENCES accounts(id),
    amount        REAL NOT NULL CHECK (amount > 0),         -- in account_id's currency
    to_account_id INTEGER REFERENCES accounts(id),
    to_amount     REAL CHECK (to_amount > 0),               -- in to_account_id's currency
    category_id   INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    note          TEXT,
    cycle_id      INTEGER REFERENCES cycles(id) ON DELETE CASCADE,  -- set on payday-generated rows
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK ((kind = 'transfer') = (to_account_id IS NOT NULL AND to_amount IS NOT NULL)),
    CHECK (to_account_id IS NULL OR to_account_id <> account_id)
  );
  CREATE INDEX idx_tx_date ON transactions(date);
  CREATE INDEX idx_tx_account ON transactions(account_id);
  CREATE INDEX idx_tx_to_account ON transactions(to_account_id);
  CREATE INDEX idx_tx_category ON transactions(category_id);
  CREATE INDEX idx_tx_cycle ON transactions(cycle_id);

  CREATE TABLE cycle_allocations (
    id             INTEGER PRIMARY KEY,
    cycle_id       INTEGER NOT NULL REFERENCES cycles(id) ON DELETE CASCADE,
    rule_id        INTEGER REFERENCES allocation_rules(id) ON DELETE SET NULL,
    rule_name      TEXT NOT NULL,
    account_id     INTEGER NOT NULL REFERENCES accounts(id),
    amount         REAL NOT NULL,   -- salary currency
    to_amount      REAL NOT NULL,   -- target account currency
    transaction_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL
  );
  CREATE INDEX idx_alloc_cycle ON cycle_allocations(cycle_id);
  `,
  /* 2: exchange-rate snapshot per cycle: {"base":"USD","per_base":{"USD":1,"KHR":4100}} */ `
  ALTER TABLE cycles ADD COLUMN rates TEXT;
  `,
];

export function migrate(db: DatabaseSync) {
  const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = user_version; i < migrations.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(migrations[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}
