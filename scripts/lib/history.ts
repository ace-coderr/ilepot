import type { CoinGeckoClient } from './coingecko';
import { marketChartSchema } from './cg-schemas';

const DAY_MS = 86_400_000;
/** CoinGecko's history starts in 2013; ask from 2013-01-01. */
export const HISTORY_FROM_SEC = Date.UTC(2013, 0, 1) / 1000;

/**
 * Chunk size for market_chart/range requests. null = whole range in one call.
 * Verified in docs/verification.md: for vs_currency=ngn a single call returns
 * the complete daily range, while 365-day chunks silently drop the NGN data
 * before 2020-10-15. So one call per asset is used.
 */
export const HISTORY_CHUNK_DAYS: number | null = null;

export type RawPoint = [number, number | null];
export type DailyPoint = [string, number];

/**
 * Reduces CoinGecko points to one close per UTC day: the earliest point of
 * each day (the 00:00 UTC daily close). A trailing intraday point (the "now"
 * price CoinGecko appends) is dropped when it is not near midnight, so every
 * kept point is a daily close. Null or non-positive prices are dropped.
 */
export function toDaily(raw: readonly RawPoint[]): DailyPoint[] {
  const byDay = new Map<string, number>(); // date -> timestamp kept
  const priceAt = new Map<number, number>();
  for (const [ts, price] of raw) {
    if (price === null || !Number.isFinite(price) || price <= 0) continue;
    const date = new Date(ts).toISOString().slice(0, 10);
    const kept = byDay.get(date);
    if (kept === undefined || ts < kept) {
      byDay.set(date, ts);
      priceAt.set(ts, price);
    }
  }
  const days = [...byDay.entries()].sort((a, b) => a[1] - b[1]);
  const last = days.at(-1);
  if (last && last[1] % DAY_MS > 2 * 3_600_000) days.pop(); // intraday point, not a daily close
  return days.map(([date, ts]) => [date, priceAt.get(ts)!]);
}

export interface HistoryFetchResult {
  points: DailyPoint[];
  calls: number;
  rawCount: number;
  firstRawTs: number | null;
}

/**
 * NGN daily history from /coins/{id}/market_chart/range. With `chunkDays`
 * null the whole range is requested in one call; otherwise in consecutive
 * chunks, de-duplicated by day.
 */
export async function fetchNgnHistory(
  client: CoinGeckoClient,
  coinId: string,
  opts: { fromSec?: number; toSec: number; chunkDays: number | null },
): Promise<HistoryFetchResult> {
  const from = opts.fromSec ?? HISTORY_FROM_SEC;
  const ranges: Array<[number, number]> = [];
  if (opts.chunkDays === null) ranges.push([from, opts.toSec]);
  else {
    const step = opts.chunkDays * 86_400;
    for (let a = from; a < opts.toSec; a += step) ranges.push([a, Math.min(a + step, opts.toSec)]);
  }
  const raw: RawPoint[] = [];
  for (const [a, b] of ranges) {
    const res = await client.get(
      `/coins/${encodeURIComponent(coinId)}/market_chart/range`,
      { vs_currency: 'ngn', from: a, to: b, interval: 'daily' },
      marketChartSchema,
    );
    raw.push(...res.prices);
  }
  raw.sort((x, y) => x[0] - y[0]);
  return { points: toDaily(raw), calls: ranges.length, rawCount: raw.length, firstRawTs: raw[0]?.[0] ?? null };
}
