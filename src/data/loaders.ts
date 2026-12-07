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
    res = await fetch(`${baseUrl}data/${file}`, { cache: 'no-cache' });
  } catch (e) {
    throw new SnapshotLoadError(file, `network error (${(e as Error).message})`);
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

/** Converts a history file into the engine's PricePoint series. */
export function toSeries(file: HistoryFile): PricePoint[] {
  return file.points.map(([date, price]) => ({ date, price }));
}
