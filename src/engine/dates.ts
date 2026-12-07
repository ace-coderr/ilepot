/**
 * UTC calendar-date helpers on ISO "YYYY-MM-DD" strings.
 * Pure functions, no I/O, no local-timezone dependence.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function assertIsoDate(date: string): void {
  const m = ISO_DATE.exec(date);
  if (!m) throw new Error(`Invalid ISO date: ${date}`);
  const [, y, mo, d] = m;
  const t = Date.UTC(Number(y), Number(mo) - 1, Number(d));
  if (toIsoDate(t) !== date) throw new Error(`Invalid calendar date: ${date}`);
}

/** Milliseconds since epoch → "YYYY-MM-DD" (UTC). */
export function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" → whole days since 1970-01-01 (UTC). */
export function dayNumber(date: string): number {
  const m = ISO_DATE.exec(date);
  if (!m) throw new Error(`Invalid ISO date: ${date}`);
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / MS_PER_DAY);
}

export function fromDayNumber(day: number): string {
  return toIsoDate(day * MS_PER_DAY);
}

export function addDays(date: string, days: number): string {
  return fromDayNumber(dayNumber(date) + days);
}

/**
 * Adds calendar months. The day of month is clamped to the target month's
 * length, so 2024-01-31 + 1 month = 2024-02-29.
 */
export function addMonths(date: string, months: number): string {
  const m = ISO_DATE.exec(date);
  if (!m) throw new Error(`Invalid ISO date: ${date}`);
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1 + months;
  const d = Number(m[3]);
  const targetYear = y + Math.floor(mo / 12);
  const targetMonth = ((mo % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return toIsoDate(Date.UTC(targetYear, targetMonth, Math.min(d, lastDay)));
}

export function daysBetween(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}
