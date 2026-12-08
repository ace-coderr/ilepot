import type { z } from 'zod';
import type { PricePoint } from '../engine/series';
import {
  LIVE_FILES,
  historyFileName,
  historyFileSchema,
  manifestSchema,
  mintsFileSchema,
  poolsFileSchema,
  pricesFileSchema,
  type HistoryFile,
} from './schemas';

/** Thrown when a snapshot file is missing or fails validation. Never swallowed silently. */
export class SnapshotLoadError extends Error {
  constructor(
    readonly file: string,
    message: string,
  ) {
    super(`${file}: ${message}`);
  }
}

async function loadJson<S extends z.ZodTypeAny>(baseUrl: string, file: string, schema: S): Promise<z.infer<S>> {
  let res: Response;
  try {
    // A hung request must end in an error the page can show, never an endless "Loading".
    res = await fetch(`${baseUrl}data/${file}`, { cache: 'no-cache', signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    const err = e as Error;
    throw new SnapshotLoadError(file, err.name === 'TimeoutError' ? 'timed out after 20 s' : `network error (${err.message})`);
  }
  if (!res.ok) throw new SnapshotLoadError(file, `HTTP ${res.status}`);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new SnapshotLoadError(file, `invalid snapshot (${first?.path.join('.')}: ${first?.message})`);
  }
  return parsed.data;
}

export const loadManifest = (baseUrl: string) => loadJson(baseUrl, LIVE_FILES.manifest, manifestSchema);
export const loadPrices = (baseUrl: string) => loadJson(baseUrl, LIVE_FILES.prices, pricesFileSchema);
export const loadMints = (baseUrl: string) => loadJson(baseUrl, LIVE_FILES.mints, mintsFileSchema);
export const loadPools = (baseUrl: string) => loadJson(baseUrl, LIVE_FILES.pools, poolsFileSchema);
export const loadHistory = (baseUrl: string, coinId: string) =>
  loadJson(baseUrl, historyFileName(coinId), historyFileSchema);

/**
 * First date of the latest unbroken stretch of daily closes (no gap longer
 * than `maxGapDays`). CoinGecko's NGN history can have an isolated early
 * stretch followed by a long gap; this is where usable history really starts.
 */
export function continuousFrom(file: HistoryFile, maxGapDays = 3): string {
  const p = file.points;
  for (let i = p.length - 1; i > 0; i--) {
    const gap = (Date.parse(p[i]![0]) - Date.parse(p[i - 1]![0])) / 86_400_000;
    if (gap > maxGapDays) return p[i]![0];
  }
  return p[0]![0];
}

/** Converts a history file into the engine's PricePoint series. */
export function toSeries(file: HistoryFile): PricePoint[] {
  return file.points.map(([date, price]) => ({ date, price }));
}
