import type { Currency } from '@/types';

export function money(amount: number, code: string, currencies: Currency[] | Map<string, Currency>, opts: { sign?: boolean } = {}) {
  const c = currencies instanceof Map ? currencies.get(code) : currencies.find((x) => x.code === code);
  const decimals = c?.decimals ?? 2;
  // Round first so float residue (-0.0000001) never shows as "−$0.00"; `|| 0` drops negative zero.
  const f = 10 ** decimals;
  const rounded = Math.round(amount * f) / f || 0;
  const abs = Math.abs(rounded).toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  const sym = c?.symbol ?? code;
  const sign = rounded < 0 ? '−' : opts.sign && rounded > 0 ? '+' : '';
  // Riel is conventionally written after the number; most others before.
  return code === 'KHR' ? `${sign}${abs} ${sym}` : `${sign}${sym}${abs}`;
}

export function compact(amount: number, code: string, currencies: Currency[]) {
  const c = currencies.find((x) => x.code === code);
  const abs = Math.abs(amount);
  if (abs < 10_000) return money(amount, code, currencies);
  const s = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(amount);
  return code === 'KHR' ? `${s} ${c?.symbol ?? code}` : `${c?.symbol ?? code}${s}`;
}

export function dayLabel(d: string) {
  const t = todayISO();
  const y = new Date(Date.now() - 86_400_000).toLocaleDateString('en-CA');
  if (d === t) return 'Today';
  if (d === y) return 'Yesterday';
  return new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}

export function shortDate(d: string) {
  return new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function longDate(d: string) {
  return new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function todayISO() {
  return new Date().toLocaleDateString('en-CA');
}

/** Validated categorical palette (fixed order) — offered as swatches for accounts & categories. */
export const PALETTE = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#8a8a8a'];
