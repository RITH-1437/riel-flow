import { all } from '../db/index.js';
import { badRequest } from '../lib/http.js';
import { getSettings } from './settings.js';

export interface Currency {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  per_base: number;
}

export function listCurrencies(): Currency[] {
  return all<Currency>('SELECT * FROM currencies ORDER BY per_base = 1 DESC, code');
}

/** Snapshot of rates for a single request/computation. */
export class Fx {
  readonly base: string;
  private map: Map<string, Currency>;

  constructor() {
    this.base = getSettings().base_currency;
    this.map = new Map(listCurrencies().map((c) => [c.code, c]));
  }

  currency(code: string): Currency {
    const c = this.map.get(code);
    if (!c) throw badRequest(`Unknown currency ${code}`);
    return c;
  }

  round(amount: number, code: string): number {
    const f = 10 ** this.currency(code).decimals;
    return Math.round((amount + Number.EPSILON) * f) / f;
  }

  convert(amount: number, from: string, to: string): number {
    if (from === to) return this.round(amount, to);
    return this.round((amount / this.currency(from).per_base) * this.currency(to).per_base, to);
  }

  snapshot() {
    return { base: this.base, per_base: Object.fromEntries([...this.map.values()].map((c) => [c.code, c.per_base])) };
  }

  /** Base-currency value, rounded to 2dp for reporting. */
  toBase(amount: number, from: string): number {
    const v = (amount / this.currency(from).per_base) * this.currency(this.base).per_base;
    return Math.round(v * 100) / 100;
  }
}
