import { badRequest } from './http.js';

export type Obj = Record<string, unknown>;

export function asObject(b: unknown): Obj {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw badRequest('Expected a JSON object body');
  return b as Obj;
}

const missing = (x: unknown) => x === undefined || x === null || x === '';
const fail = (k: string, msg: string) => badRequest(`"${k}" ${msg}`);

function string(o: Obj, k: string, max = 200): string | undefined {
  const x = o[k];
  if (missing(x)) return undefined;
  if (typeof x !== 'string') throw fail(k, 'must be a string');
  const t = x.trim();
  if (t.length > max) throw fail(k, `must be at most ${max} characters`);
  return t || undefined;
}

/** Largest magnitude any amount/rate may have (keeps values finite and balances meaningful). */
export const MAX_NUMBER = 1e12;

interface NumOpts {
  min?: number;
  max?: number;
  positive?: boolean;
  integer?: boolean;
}
function number(o: Obj, k: string, opts: NumOpts = {}): number | undefined {
  const x = o[k];
  if (missing(x)) return undefined;
  const n = typeof x === 'string' ? Number(x) : x;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw fail(k, 'must be a number');
  if (opts.integer && !Number.isInteger(n)) throw fail(k, 'must be an integer');
  if (opts.positive && n <= 0) throw fail(k, 'must be greater than 0');
  if (opts.min !== undefined && n < opts.min) throw fail(k, `must be ≥ ${opts.min}`);
  if (opts.max !== undefined && n > opts.max) throw fail(k, `must be ≤ ${opts.max}`);
  if (Math.abs(n) > MAX_NUMBER) throw fail(k, 'is too large (max 1,000,000,000,000)');
  return n;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function date(o: Obj, k: string): string | undefined {
  const x = string(o, k, 10);
  if (x === undefined) return undefined;
  const d = new Date(`${x}T00:00:00Z`);
  if (!DATE_RE.test(x) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== x)
    throw fail(k, 'must be a date (YYYY-MM-DD)');
  return x;
}

function bool(o: Obj, k: string): boolean | undefined {
  const x = o[k];
  if (missing(x)) return undefined;
  if (typeof x === 'boolean') return x;
  if (x === 0 || x === 1) return x === 1;
  throw fail(k, 'must be true or false');
}

function oneOf<T extends string>(o: Obj, k: string, values: readonly T[]): T | undefined {
  const x = string(o, k);
  if (x === undefined) return undefined;
  if (!values.includes(x as T)) throw fail(k, `must be one of: ${values.join(', ')}`);
  return x as T;
}

function required<A extends unknown[], R>(fn: (o: Obj, k: string, ...a: A) => R | undefined) {
  return (o: Obj, k: string, ...a: A): R => {
    const r = fn(o, k, ...a);
    if (r === undefined) throw fail(k, 'is required');
    return r;
  };
}

/** Optional readers return undefined when absent. */
export const opt = { string, number, date, bool, oneOf };
/** Required readers throw 400 when absent. */
export const req = {
  string: required(string),
  number: required(number),
  date: required(date),
  bool: required(bool),
  oneOf: <T extends string>(o: Obj, k: string, values: readonly T[]) => required(oneOf<T>)(o, k, values),
};
