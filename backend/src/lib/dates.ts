/** All dates are plain local calendar dates as 'YYYY-MM-DD' strings. */

const toUTC = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const fmt = (d: Date) => d.toISOString().slice(0, 10);

/** Today in the server's timezone (set TZ in docker-compose). */
export function today(): string {
  return new Date().toLocaleDateString('en-CA'); // en-CA => YYYY-MM-DD
}

export function addDays(s: string, n: number): string {
  const d = toUTC(s);
  d.setUTCDate(d.getUTCDate() + n);
  return fmt(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86_400_000);
}

export type PaydayAdjust = 'none' | 'previous_business_day' | 'next_business_day';

/** Payday for a given month: clamps day to month length, then shifts off weekends. */
export function paydayInMonth(year: number, month0: number, day: number, adjust: PaydayAdjust): string {
  const last = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const d = new Date(Date.UTC(year, month0, Math.min(day, last)));
  const wd = d.getUTCDay(); // 0 Sun, 6 Sat
  if (adjust === 'previous_business_day') {
    if (wd === 6) d.setUTCDate(d.getUTCDate() - 1);
    if (wd === 0) d.setUTCDate(d.getUTCDate() - 2);
  } else if (adjust === 'next_business_day') {
    if (wd === 6) d.setUTCDate(d.getUTCDate() + 2);
    if (wd === 0) d.setUTCDate(d.getUTCDate() + 1);
  }
  return fmt(d);
}

/** First payday on or after `from`. */
export function paydayOnOrAfter(from: string, day: number, adjust: PaydayAdjust): string {
  const f = toUTC(from);
  const candidates: string[] = [];
  for (let i = -1; i <= 2; i++) {
    const ref = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + i, 1));
    candidates.push(paydayInMonth(ref.getUTCFullYear(), ref.getUTCMonth(), day, adjust));
  }
  return candidates.filter((c) => c >= from).sort()[0];
}

/** First payday strictly after `date`. */
export function paydayAfter(date: string, day: number, adjust: PaydayAdjust): string {
  return paydayOnOrAfter(addDays(date, 1), day, adjust);
}

/** Last payday strictly before `date`. */
export function paydayBefore(date: string, day: number, adjust: PaydayAdjust): string {
  const f = toUTC(date);
  const candidates: string[] = [];
  for (let i = -2; i <= 1; i++) {
    const ref = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + i, 1));
    candidates.push(paydayInMonth(ref.getUTCFullYear(), ref.getUTCMonth(), day, adjust));
  }
  return candidates.filter((c) => c < date).sort().at(-1)!;
}

/**
 * The scheduled payday a salary received on `date` belongs to: the nearest of the previous
 * and next scheduled paydays (an exact match is itself; ties count as late, not early).
 */
export function scheduledPaydayFor(date: string, day: number, adjust: PaydayAdjust): string {
  const next = paydayOnOrAfter(date, day, adjust);
  if (next === date) return date;
  const prev = paydayBefore(date, day, adjust);
  return daysBetween(date, next) < daysBetween(prev, date) ? next : prev;
}
