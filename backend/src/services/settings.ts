import { all, get, run, tx } from '../db/index.js';
import type { PaydayAdjust } from '../lib/dates.js';
import { badRequest } from '../lib/http.js';

export interface Settings {
  base_currency: string;
  payday_day: number;
  payday_adjust: PaydayAdjust;
  default_salary_amount: number;
  default_income_account_id: number | null;
  /** Written by the server only (not via PUT /settings). */
  last_backup_at: string | null;
  last_backup_kind: 'sqlite' | 'json' | null;
  last_restore_at: string | null;
}

const DEFAULTS: Settings = {
  base_currency: 'USD',
  payday_day: 25,
  payday_adjust: 'previous_business_day',
  default_salary_amount: 0,
  default_income_account_id: null,
  last_backup_at: null,
  last_backup_kind: null,
  last_restore_at: null,
};

export function getSettings(): Settings {
  const out: Record<string, unknown> = { ...DEFAULTS };
  for (const r of all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
    if (r.key in DEFAULTS) out[r.key] = JSON.parse(r.value);
  }
  return out as unknown as Settings;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  return tx(() => {
    const current = getSettings();
    if (patch.base_currency && patch.base_currency !== current.base_currency) {
      rebase(patch.base_currency);
    }
    if (patch.default_income_account_id != null) {
      if (!get('SELECT 1 FROM accounts WHERE id = :id', { id: patch.default_income_account_id }))
        throw badRequest('default_income_account_id: account does not exist');
    }
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || !(key in DEFAULTS)) continue;
      run(
        `INSERT INTO settings (key, value) VALUES (:key, :value)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        { key, value: JSON.stringify(value) },
      );
    }
    return getSettings();
  });
}

/** Re-express every currency's rate relative to a new base currency. */
function rebase(newBase: string) {
  const nb = get<{ per_base: number }>('SELECT per_base FROM currencies WHERE code = :c', { c: newBase });
  if (!nb) throw badRequest(`Unknown currency ${newBase}`);
  // Snap to 10 significant digits so a round trip (USD -> KHR -> USD) gives back exactly 4100, not
  // 4099.999999999999 or 4100.00000001. 10 digits is far finer than any exchange rate needs.
  for (const c of all<{ code: string; per_base: number }>('SELECT code, per_base FROM currencies'))
    run('UPDATE currencies SET per_base = :p WHERE code = :c', {
      c: c.code,
      p: c.code === newBase ? 1 : Number((c.per_base / nb.per_base).toPrecision(10)),
    });
}
