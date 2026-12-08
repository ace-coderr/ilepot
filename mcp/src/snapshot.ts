/**
 * Loads the same snapshot the site reads (data/live/*.json and
 * data/history/*.ngn.json), validated with the site's own zod schemas, from a
 * local folder or from the deployed site. Read-only: nothing is written.
 */
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { z } from 'zod';
import { SnapshotLoadError, toSeries } from '../../src/data/loaders';
import {
  HISTORY_COINS,
  LIVE_FILES,
  historyFileName,
  historyFileSchema,
  manifestSchema,
  mintsFileSchema,
  poolsFileSchema,
  pricesFileSchema,
  type HistoryCoin,
  type HistoryFile,
  type ManifestFile,
  type MintsFile,
  type PoolsFile,
  type PricesFile,
} from '../../src/data/schemas';
import type { PricePoint } from '../../src/engine';
import { mintDepths, type MintDepth } from '../../src/lib/derive';
import type { MarketAsset } from '../../src/lib/scenario';

/** Largest snapshot file read (the biggest today, a history file, is about 140 kB). */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
/** Per file, the same as the site's loader (src/data/loaders.ts). */
export const FETCH_TIMEOUT_MS = 20_000;

/** `label` is what results show for a folder (never the full local path). */
export type SnapshotSource = { kind: 'dir'; path: string; label: string } | { kind: 'url'; base: string };

export interface Snapshot {
  source: SnapshotSource;
  manifest: ManifestFile;
  prices: PricesFile;
  mints: MintsFile;
  pools: PoolsFile;
  history: Record<HistoryCoin, HistoryFile>;
  series: Record<MarketAsset, PricePoint[]>;
  depths: MintDepth[];
  /** The manifest's generatedAt: the snapshot time the site shows. */
  generatedAt: string;
}

async function readDir(dir: string, file: string): Promise<unknown> {
  const p = join(dir, ...file.split('/'));
  let size: number;
  try {
    size = (await stat(p)).size;
  } catch {
    throw new SnapshotLoadError(file, 'missing');
  }
  if (size > MAX_FILE_BYTES) throw new SnapshotLoadError(file, `${size} bytes, over the ${MAX_FILE_BYTES}-byte limit`);
  try {
    return JSON.parse(await readFile(p, 'utf8'));
  } catch {
    throw new SnapshotLoadError(file, 'not valid JSON');
  }
}

async function readUrl(base: string, file: string, fetchImpl: typeof fetch): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(new URL(file, base), { headers: { Accept: 'application/json' } });
  } catch (e) {
    throw new SnapshotLoadError(file, (e as Error).message);
  }
  if (!res.ok) throw new SnapshotLoadError(file, `HTTP ${res.status}`);
  try {
    return JSON.parse(await res.text());
  } catch {
    throw new SnapshotLoadError(file, 'not valid JSON');
  }
}

/** Same check and message as the site's loader (src/data/loaders.ts). */
function validate<S extends z.ZodTypeAny>(file: string, schema: S, raw: unknown): z.infer<S> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new SnapshotLoadError(file, `invalid snapshot (${first?.path.join('.')}: ${first?.message})`);
  }
  return parsed.data;
}

export async function loadSnapshot(source: SnapshotSource, fetchImpl: typeof fetch): Promise<Snapshot> {
  const read = async <S extends z.ZodTypeAny>(file: string, schema: S): Promise<z.infer<S>> =>
    validate(file, schema, source.kind === 'dir' ? await readDir(source.path, file) : await readUrl(source.base, file, fetchImpl));
  // One file at a time: a small, polite load (8 files) that fails on the first bad one.
  const manifest = await read(LIVE_FILES.manifest, manifestSchema);
  const prices = await read(LIVE_FILES.prices, pricesFileSchema);
  const mints = await read(LIVE_FILES.mints, mintsFileSchema);
  const pools = await read(LIVE_FILES.pools, poolsFileSchema);
  const history = {} as Record<HistoryCoin, HistoryFile>;
  const series = {} as Record<MarketAsset, PricePoint[]>;
  for (const id of HISTORY_COINS) {
    const h = await read(historyFileName(id), historyFileSchema);
    if (h.coinId !== id) throw new SnapshotLoadError(historyFileName(id), `holds ${h.coinId}, expected ${id}`);
    history[id] = h;
    series[id] = toSeries(h);
  }
  return { source, manifest, prices, mints, pools, history, series, depths: mintDepths(pools), generatedAt: manifest.generatedAt };
}

export interface Freshness {
  generatedAt: string;
  ageHours: number;
  maxAgeHours: number;
}

/** Refuses a snapshot older than the limit (or stamped in the future). */
export function checkFreshness(generatedAt: string, now: number, maxAgeHours: number): Freshness {
  const t = Date.parse(generatedAt);
  const ageHours = (now - t) / 3_600_000;
  if (!Number.isFinite(ageHours)) throw new Error(`The snapshot time "${generatedAt}" is not a date.`);
  if (ageHours < -0.25) throw new Error(`The snapshot is stamped ${generatedAt}, in the future. Refusing to use it.`);
  if (ageHours > maxAgeHours) {
    throw new Error(
      `The snapshot was generated at ${generatedAt}, ${ageHours.toFixed(1)} hours ago, older than this server's ${maxAgeHours}-hour limit. ` +
        'The deployed site refreshes it hourly: unset ILEPOT_DATA_DIR to read the live site, or run npm run fetch:live to refresh data/live.',
    );
  }
  return { generatedAt, ageHours: Math.max(0, ageHours), maxAgeHours };
}

export function describeSource(s: SnapshotSource): string {
  return s.kind === 'dir' ? s.label : s.base;
}
