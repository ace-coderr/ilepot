import type { HistoryFile, MintsFile, PoolsFile, Pool } from '../data/schemas';
import type { QuoteSidePool } from '../engine';

/**
 * Stat derivations for the UI. Every figure shown on screen is computed here
 * from snapshot files (data/history, data/live), never typed in by hand.
 */

const DAY_MS = 86_400_000;

/** First date of the latest unbroken run of daily closes (gaps > maxGapDays break it). */
export function continuousStart(points: ReadonlyArray<readonly [string, number]>, maxGapDays = 3): string | null {
  if (points.length === 0) return null;
  for (let i = points.length - 1; i > 0; i--) {
    const gap = (Date.parse(points[i]![0]) - Date.parse(points[i - 1]![0])) / DAY_MS;
    if (gap > maxGapDays) return points[i]![0];
  }
  return points[0]![0];
}

/** Years of continuous NGN history in a history file (first continuous close to latest close). */
export function historyYears(file: Pick<HistoryFile, 'points' | 'latestDate'>): number {
  const from = continuousStart(file.points);
  if (!from) return 0;
  return (Date.parse(file.latestDate) - Date.parse(from)) / DAY_MS / 365.25;
}

export function goldMints(mints: MintsFile) {
  return mints.mints.filter((m) => m.role === 'gold');
}

/**
 * Coins whose USDC depth we treat as issuer-managed: a single provider holds
 * almost all of it, so it can be withdrawn at that provider's discretion and
 * is not independent market depth.
 */
export const ISSUER_MANAGED: Record<string, string> = {
  'gold-token-sa-dgld-tokenized-gold':
    'Almost all DGLD USDC depth sits in one pool on one venue. IléPot treats it as issuer-managed liquidity that a single provider can withdraw.',
};

export interface MintDepth {
  coinId: string;
  symbol: string;
  mint: string;
  role: 'gold' | 'usdc' | 'sol';
  usdcDepthUsd: number;
  headlineUsd: number;
  usdcPools: number;
  /** Share of USDC depth held by the single largest pool (0..1); 0 when there is no depth. */
  topPoolShare: number;
  /** Any USDC pool is concentrated liquidity (true) or of unknown type ('unknown'). */
  concentrated: boolean | 'unknown';
  issuerManaged: string | null;
  pools: Pool[];
}

export function mintDepths(pools: PoolsFile): MintDepth[] {
  return pools.tokens.map((t) => {
    const usdc = t.pools.filter((p) => p.counterIsUsdc && p.usdcCounterUsd > 0);
    const total = usdc.reduce((s, p) => s + p.usdcCounterUsd, 0);
    const top = usdc.reduce((m, p) => Math.max(m, p.usdcCounterUsd), 0);
    const concentrated: boolean | 'unknown' = usdc.some((p) => p.concentrated === true)
      ? true
      : usdc.some((p) => p.concentrated === 'unknown')
        ? 'unknown'
        : false;
    return {
      coinId: t.coinId,
      symbol: t.symbol,
      mint: t.mint,
      role: t.role,
      usdcDepthUsd: total,
      headlineUsd: t.headlineReserveUsd,
      usdcPools: usdc.length,
      topPoolShare: total > 0 ? top / total : 0,
      concentrated,
      issuerManaged: ISSUER_MANAGED[t.coinId] ?? null,
      pools: t.pools,
    };
  });
}

/** Gold mints ranked by USDC-side depth, deepest first. */
export function rankGoldByDepth(depths: readonly MintDepth[]): MintDepth[] {
  return depths.filter((d) => d.role === 'gold').sort((a, b) => b.usdcDepthUsd - a.usdcDepthUsd);
}

/**
 * The gold mint IléPot suggests holding: the deepest USDC-side market that is
 * not issuer-managed. Null when no gold mint has USDC depth.
 */
export function suggestedGold(depths: readonly MintDepth[]): MintDepth | null {
  return rankGoldByDepth(depths).find((d) => d.usdcDepthUsd > 0 && !d.issuerManaged) ?? null;
}

export function totalGoldUsdcDepth(depths: readonly MintDepth[]): number {
  return depths.filter((d) => d.role === 'gold').reduce((s, d) => s + d.usdcDepthUsd, 0);
}

/**
 * Which NGN history prices a Solana gold mint in the backtest. Only PAXG and
 * XAUT have long NGN histories on CoinGecko, so every gold mint is priced by
 * one of them: XAUt0 by XAUT (tether-gold), everything else by PAXG (pax-gold).
 * The held token can trade away from its proxy.
 */
export function goldProxy(coinId: string): 'pax-gold' | 'tether-gold' {
  return coinId === 'tether-gold-tokens' || coinId === 'tether-gold' ? 'tether-gold' : 'pax-gold';
}

/** USDC-paired pools of one mint in the engine's exit-depth shape. */
export function quoteSidePools(d: MintDepth): QuoteSidePool[] {
  return d.pools
    .filter((p) => p.counterIsUsdc && p.usdcCounterUsd > 0)
    .map((p) => ({ poolAddress: p.address, dexId: p.dexId, quoteSideUsd: p.usdcCounterUsd, concentrated: p.concentrated }));
}

/** Shortest and longest continuous NGN history across the loaded files, in years; null when none are loaded. */
export function historyYearsRange(files: ReadonlyArray<Pick<HistoryFile, 'points' | 'latestDate'> | undefined>): { min: number; max: number } | null {
  const ys = files.filter((f): f is Pick<HistoryFile, 'points' | 'latestDate'> => !!f).map(historyYears);
  return ys.length ? { min: Math.min(...ys), max: Math.max(...ys) } : null;
}
