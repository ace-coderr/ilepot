import { dayNumber } from './dates';

/** One daily close, NGN per unit of the asset. */
export interface PricePoint {
  date: string; // YYYY-MM-DD (UTC)
  price: number;
}

/** Validates a series is strictly ascending by date with positive finite prices. */
export function assertSeries(series: readonly PricePoint[], label = 'series'): void {
  let prev = -Infinity;
  for (const p of series) {
    const d = dayNumber(p.date);
    if (d <= prev) throw new Error(`${label}: dates must be strictly ascending (at ${p.date})`);
    if (!Number.isFinite(p.price) || p.price <= 0) throw new Error(`${label}: bad price on ${p.date}`);
    prev = d;
  }
}

/**
 * Price on `date`, or the latest earlier close if `date` itself is missing,
 * provided that close is at most `maxStaleDays` old. Returns null otherwise.
 * Never looks forward in time.
 */
export function priceOnOrBefore(
  series: readonly PricePoint[],
  date: string,
  maxStaleDays: number,
): number | null {
  const target = dayNumber(date);
  let lo = 0;
  let hi = series.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const d = dayNumber(series[mid]!.date);
    if (d <= target) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (found < 0) return null;
  const p = series[found]!;
  if (target - dayNumber(p.date) > maxStaleDays) return null;
  return p.price;
}
