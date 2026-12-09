import { z } from 'zod';

/**
 * Schemas for the snapshot files in data/. The snapshot job validates against
 * these before writing anything; the web layer validates again on load.
 */

export const ATTRIBUTION = {
  text: 'Data provided by CoinGecko',
  url: 'https://www.coingecko.com/en/api',
} as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD');
const isoDateTime = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'expected ISO date-time');
const positive = z.number().finite().positive();
const nonNegative = z.number().finite().nonnegative();
const solanaAddress = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'expected a base58 Solana address');

/** The wording before 9 Dec 2026. Files written then still validate until the live data is regenerated. */
const PREVIOUS_ATTRIBUTION_TEXT = 'Data by CoinGecko API';

export const attributionSchema = z.object({
  text: z.union([z.literal(ATTRIBUTION.text), z.literal(PREVIOUS_ATTRIBUTION_TEXT)]),
  url: z.literal(ATTRIBUTION.url),
});

export const sourceSchema = z.object({
  provider: z.literal('CoinGecko API'),
  endpoints: z.array(z.string().min(1)).min(1),
  note: z.string().optional(),
});

const envelope = {
  schemaVersion: z.literal(1),
  generatedAt: isoDateTime,
  source: sourceSchema,
  attribution: attributionSchema,
};

/** Daily NGN close history for one CoinGecko coin. */
export const historyFileSchema = z
  .object({
    ...envelope,
    kind: z.literal('history'),
    coinId: z.string().min(1),
    vsCurrency: z.literal('ngn'),
    earliestDate: isoDate,
    latestDate: isoDate,
    pointCount: z.number().int().positive(),
    /** [YYYY-MM-DD, NGN close at 00:00 UTC], strictly ascending. */
    points: z.array(z.tuple([isoDate, positive])).min(1),
  })
  .superRefine((f, ctx) => {
    if (f.points.length !== f.pointCount) ctx.addIssue({ code: 'custom', message: 'pointCount mismatch' });
    if (f.points[0]?.[0] !== f.earliestDate) ctx.addIssue({ code: 'custom', message: 'earliestDate mismatch' });
    if (f.points.at(-1)?.[0] !== f.latestDate) ctx.addIssue({ code: 'custom', message: 'latestDate mismatch' });
    for (let i = 1; i < f.points.length; i++) {
      if (f.points[i]![0] <= f.points[i - 1]![0]) {
        ctx.addIssue({ code: 'custom', message: `points not strictly ascending at ${f.points[i]![0]}` });
        break;
      }
    }
  });
export type HistoryFile = z.infer<typeof historyFileSchema>;

export const pricesFileSchema = z.object({
  ...envelope,
  kind: z.literal('prices'),
  prices: z.record(
    z.string(),
    z.object({ ngn: positive, usd: positive, lastUpdatedAt: isoDateTime }),
  ),
  /** CoinGecko's USD→NGN rate from /exchange_rates (NGN per 1 USD). */
  ngnPerUsd: positive,
});
export type PricesFile = z.infer<typeof pricesFileSchema>;

export const verifiedMintSchema = z.object({
  coinId: z.string().min(1),
  symbol: z.string().min(1),
  name: z.string().min(1),
  mint: solanaAddress,
  decimals: z.number().int().nonnegative().nullable(),
  role: z.enum(['gold', 'usdc', 'sol']),
  /** GeckoTerminal's coingecko_coin_id for this mint agreed with coinId. */
  onchainIdMatches: z.boolean(),
});
export type VerifiedMint = z.infer<typeof verifiedMintSchema>;

export const mintsFileSchema = z.object({
  ...envelope,
  kind: z.literal('mints'),
  goldCategoryId: z.string(),
  goldCoinsChecked: z.number().int().nonnegative(),
  mints: z.array(verifiedMintSchema),
});
export type MintsFile = z.infer<typeof mintsFileSchema>;

export const poolSideSchema = z.object({
  address: z.string(),
  symbol: z.string().nullable(),
  balance: nonNegative.nullable(),
  liquidityUsd: nonNegative.nullable(),
});

export const poolSchema = z.object({
  address: z.string(),
  name: z.string(),
  dexId: z.string(),
  concentrated: z.union([z.boolean(), z.literal('unknown')]),
  /** Headline reserve (both sides). Can be one-sided: do not use for sell depth. */
  reserveUsd: nonNegative,
  base: poolSideSchema,
  quote: poolSideSchema,
  /** The side a seller of this token is paid from. */
  counterSide: z.enum(['base', 'quote']),
  counterIsUsdc: z.boolean(),
  /** USD value of the counter side when it is USDC, else 0. Used for sell depth. */
  usdcCounterUsd: nonNegative,
});
export type Pool = z.infer<typeof poolSchema>;

export const poolsFileSchema = z.object({
  ...envelope,
  kind: z.literal('pools'),
  tokens: z.array(
    z.object({
      coinId: z.string(),
      symbol: z.string(),
      mint: solanaAddress,
      role: z.enum(['gold', 'usdc', 'sol']),
      pools: z.array(poolSchema),
      headlineReserveUsd: nonNegative,
      usdcSellDepthUsd: nonNegative,
    }),
  ),
});
export type PoolsFile = z.infer<typeof poolsFileSchema>;

export const manifestSchema = z.object({
  ...envelope,
  kind: z.literal('manifest'),
  history: z.array(
    z.object({ coinId: z.string(), file: z.string(), earliestDate: isoDate, latestDate: isoDate, pointCount: z.number() }),
  ),
  live: z.object({ prices: z.string(), mints: z.string(), pools: z.string() }),
});
export type ManifestFile = z.infer<typeof manifestSchema>;

/** Assets the planner backtests, by CoinGecko id. */
export const HISTORY_COINS = ['usd-coin', 'pax-gold', 'tether-gold', 'solana'] as const;
export type HistoryCoin = (typeof HISTORY_COINS)[number];

export const historyFileName = (coinId: string) => `history/${coinId}.ngn.json`;
export const LIVE_FILES = {
  prices: 'live/prices.json',
  mints: 'live/mints.json',
  pools: 'live/pools.json',
  manifest: 'live/manifest.json',
} as const;
