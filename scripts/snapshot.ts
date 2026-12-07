/**
 * npm run snapshot
 *
 * Fetches NGN daily history for the planner's assets, current prices, the
 * CoinGecko-verified Solana mints and their pool depth; validates everything
 * with zod; then writes data/*.json all-or-nothing. Any failure exits non-zero
 * and leaves the existing files untouched.
 */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { z } from 'zod';
import { CoinGeckoClient } from './lib/coingecko';
import { requireApiKey } from './lib/env';
import { exchangeRatesSchema, simplePriceSchema } from './lib/cg-schemas';
import { fetchNgnHistory, HISTORY_CHUNK_DAYS } from './lib/history';
import { discoverMints, GOLD_CATEGORY_ID } from './lib/discovery';
import { fetchTokenPools } from './lib/pools';
import { readJsonIfExists, writeAllOrNothing, type PendingFile } from './lib/files';
import {
  ATTRIBUTION,
  HISTORY_COINS,
  LIVE_FILES,
  historyFileName,
  historyFileSchema,
  manifestSchema,
  mintsFileSchema,
  poolsFileSchema,
  pricesFileSchema,
  type HistoryFile,
} from '../src/data/schemas';

const DAY_MS = 86_400_000;
/** Reject a history file that is shorter than this: something went wrong upstream. */
const MIN_HISTORY_POINTS = 365;
/** The newest daily close must be at most this old. */
const MAX_HISTORY_LAG_DAYS = 3;

export interface SnapshotOptions {
  client: CoinGeckoClient;
  dataDir: string;
  now?: Date;
  chunkDays?: number | null;
  log?: (msg: string) => void;
  secret?: string;
}

export interface SnapshotResult {
  written: string[];
  historyUnchanged: string[];
  requests: number;
}

function stable(value: unknown): string {
  return JSON.stringify(value, null, 1) + '\n';
}

function parseOrThrow<S extends z.ZodTypeAny>(schema: S, value: unknown, label: string): z.infer<S> {
  const r = schema.safeParse(value);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new Error(`${label} failed validation: ${i?.path.map(String).join('.')}: ${i?.message}`);
  }
  return r.data;
}

export async function runSnapshot(opts: SnapshotOptions): Promise<SnapshotResult> {
  const { client, dataDir } = opts;
  const now = opts.now ?? new Date();
  const log = opts.log ?? (() => {});
  const generatedAt = now.toISOString();
  const toSec = Math.floor(now.getTime() / 1000);
  const pending: PendingFile[] = [];
  const historyUnchanged: string[] = [];
  const manifestHistory: Array<{ coinId: string; file: string; earliestDate: string; latestDate: string; pointCount: number }> = [];

  // 1. NGN daily history
  for (const coinId of HISTORY_COINS) {
    const { points, calls } = await fetchNgnHistory(client, coinId, {
      toSec,
      chunkDays: opts.chunkDays === undefined ? HISTORY_CHUNK_DAYS : opts.chunkDays,
    });
    log(`history ${coinId}: ${points.length} daily points in ${calls} call(s)`);
    if (points.length < MIN_HISTORY_POINTS) throw new Error(`history ${coinId}: only ${points.length} points`);
    const latest = points.at(-1)![0];
    const lagDays = (now.getTime() - Date.parse(`${latest}T00:00:00Z`)) / DAY_MS;
    if (lagDays > MAX_HISTORY_LAG_DAYS) throw new Error(`history ${coinId}: newest close ${latest} is stale`);

    const rel = historyFileName(coinId);
    const path = join(dataDir, rel);
    const existingRaw = readJsonIfExists(path);
    const existing = existingRaw ? historyFileSchema.safeParse(existingRaw) : null;
    if (existing?.success) {
      const old = existing.data;
      if (points[0]![0] > old.earliestDate || points.length < old.pointCount) {
        throw new Error(
          `history ${coinId}: new data is shorter than the committed file (${points[0]![0]}, ${points.length} pts vs ${old.earliestDate}, ${old.pointCount} pts); refusing to overwrite`,
        );
      }
    }
    const unchanged = existing?.success && JSON.stringify(existing.data.points) === JSON.stringify(points);
    const file: HistoryFile = unchanged
      ? existing.data
      : parseOrThrow(
          historyFileSchema,
          {
            schemaVersion: 1,
            kind: 'history',
            generatedAt,
            source: {
              provider: 'CoinGecko API',
              endpoints: [`/coins/${coinId}/market_chart/range?vs_currency=ngn&interval=daily`],
              note: 'One close per UTC day (the 00:00 UTC point). NGN conversion is CoinGecko’s.',
            },
            attribution: ATTRIBUTION,
            coinId,
            vsCurrency: 'ngn',
            earliestDate: points[0]![0],
            latestDate: latest,
            pointCount: points.length,
            points,
          },
          `history ${coinId}`,
        );
    if (unchanged) historyUnchanged.push(rel);
    else pending.push({ path, content: stable(file) });
    manifestHistory.push({
      coinId,
      file: rel,
      earliestDate: file.earliestDate,
      latestDate: file.latestDate,
      pointCount: file.pointCount,
    });
  }

  // 2. Verified Solana mints (gold from CoinGecko platforms data, USDC, wrapped SOL)
  const discovery = await discoverMints(client);
  const usdc = discovery.mints.find((m) => m.role === 'usdc');
  const sol = discovery.mints.find((m) => m.role === 'sol');
  if (!usdc || !sol) throw new Error('could not resolve USDC and wrapped SOL mints from CoinGecko');
  for (const m of discovery.mints) {
    if (!m.onchainIdMatches) log(`warning: GeckoTerminal does not map ${m.mint} back to ${m.coinId}`);
  }
  const mintsFile = parseOrThrow(
    mintsFileSchema,
    {
      schemaVersion: 1,
      kind: 'mints',
      generatedAt,
      source: {
        provider: 'CoinGecko API',
        endpoints: [
          '/coins/categories/list',
          `/coins/markets?category=${GOLD_CATEGORY_ID}`,
          '/coins/list?include_platform=true',
          '/coins/{id}',
          '/onchain/networks/solana/tokens/{mint}',
        ],
        note: 'Mints come only from CoinGecko platform data; onchainIdMatches cross-checks GeckoTerminal’s coingecko_coin_id.',
      },
      attribution: ATTRIBUTION,
      goldCategoryId: GOLD_CATEGORY_ID,
      goldCoinsChecked: discovery.goldCoinsChecked,
      mints: discovery.mints,
    },
    'mints',
  );

  // 3. Current prices + CoinGecko's USD→NGN rate
  const priceIds = [...new Set([...HISTORY_COINS, ...discovery.mints.map((m) => m.coinId)])];
  const simple = await client.get(
    '/simple/price',
    { ids: priceIds.join(','), vs_currencies: 'ngn,usd', include_last_updated_at: true },
    simplePriceSchema,
  );
  for (const id of HISTORY_COINS) if (!simple[id]) throw new Error(`no current price for ${id}`);
  const rates = await client.get('/exchange_rates', {}, exchangeRatesSchema);
  const ngn = rates.rates.ngn?.value;
  const usd = rates.rates.usd?.value;
  if (!ngn || !usd) throw new Error('exchange_rates missing ngn or usd');
  const ngnPerUsd = ngn / usd;
  const usdcRatio = simple['usd-coin']!.ngn / ngnPerUsd;
  if (Math.abs(usdcRatio - 1) > 0.1) {
    throw new Error(`sanity check failed: USDC NGN price is ${usdcRatio.toFixed(3)}x CoinGecko's USD→NGN rate`);
  }
  const pricesFile = parseOrThrow(
    pricesFileSchema,
    {
      schemaVersion: 1,
      kind: 'prices',
      generatedAt,
      source: { provider: 'CoinGecko API', endpoints: ['/simple/price', '/exchange_rates'] },
      attribution: ATTRIBUTION,
      prices: Object.fromEntries(
        Object.entries(simple).map(([id, p]) => [
          id,
          { ngn: p.ngn, usd: p.usd, lastUpdatedAt: new Date(p.last_updated_at * 1000).toISOString() },
        ]),
      ),
      ngnPerUsd,
    },
    'prices',
  );

  // 4. Pool depth per verified mint
  const tokens = [];
  for (const m of discovery.mints) {
    const r = await fetchTokenPools(client, m.mint, usdc.mint);
    log(`pools ${m.symbol}: ${r.pools.length} pools, USDC-side depth $${r.usdcSellDepthUsd.toFixed(0)}`);
    if (r.missingComposition > 0) log(`warning: ${r.missingComposition} pool(s) for ${m.symbol} lacked composition`);
    tokens.push({
      coinId: m.coinId,
      symbol: m.symbol,
      mint: m.mint,
      role: m.role,
      pools: r.pools,
      headlineReserveUsd: r.headlineReserveUsd,
      usdcSellDepthUsd: r.usdcSellDepthUsd,
    });
  }
  const poolsFile = parseOrThrow(
    poolsFileSchema,
    {
      schemaVersion: 1,
      kind: 'pools',
      generatedAt,
      source: {
        provider: 'CoinGecko API',
        endpoints: [
          '/onchain/networks/solana/tokens/{mint}/pools',
          '/onchain/networks/solana/pools/multi/{addresses}?include_composition=true',
        ],
        note: 'usdcSellDepthUsd sums the USDC side only. reserveUsd is headline (both sides) and can be one-sided.',
      },
      attribution: ATTRIBUTION,
      tokens,
    },
    'pools',
  );

  const manifest = parseOrThrow(
    manifestSchema,
    {
      schemaVersion: 1,
      kind: 'manifest',
      generatedAt,
      source: { provider: 'CoinGecko API', endpoints: ['(see individual files)'] },
      attribution: ATTRIBUTION,
      history: manifestHistory,
      live: { prices: LIVE_FILES.prices, mints: LIVE_FILES.mints, pools: LIVE_FILES.pools },
    },
    'manifest',
  );

  pending.push(
    { path: join(dataDir, LIVE_FILES.prices), content: stable(pricesFile) },
    { path: join(dataDir, LIVE_FILES.mints), content: stable(mintsFile) },
    { path: join(dataDir, LIVE_FILES.pools), content: stable(poolsFile) },
    { path: join(dataDir, LIVE_FILES.manifest), content: stable(manifest) },
  );
  writeAllOrNothing(pending, opts.secret);
  return { written: pending.map((p) => p.path), historyUnchanged, requests: client.requestCount };
}

async function main(): Promise<void> {
  const apiKey = requireApiKey();
  const client = new CoinGeckoClient({ apiKey, log: (m) => console.log(m) });
  try {
    const r = await runSnapshot({
      client,
      dataDir: join(process.cwd(), 'data'),
      log: (m) => console.log(m),
      secret: apiKey,
    });
    console.log(
      `snapshot ok: ${r.written.length} file(s) written, ${r.historyUnchanged.length} history file(s) unchanged, ${r.requests} request(s)`,
    );
  } catch (e) {
    console.error(`snapshot FAILED, nothing written: ${client.redact(e instanceof Error ? e.message : String(e))}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  void main();
}
