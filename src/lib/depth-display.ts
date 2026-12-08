import type { MintDepth } from './derive';

/*
 * How a mint's depth is shown (kept apart from derive.ts, which the first
 * download carries; these are only needed by the exit hub and the Exit page).
 */

/**
 * The token's own symbol as it appears on-chain (its casing, e.g. XAUt0),
 * read from the snapshot's pool records; CoinGecko's coin symbol is upper case.
 * Wrapped SOL is shown as SOL. Falls back to the snapshot symbol.
 */
export function displaySymbol(d: Pick<MintDepth, 'symbol' | 'mint' | 'role' | 'pools'>): string {
  if (d.role === 'sol') return 'SOL';
  for (const p of d.pools) {
    for (const side of [p.base, p.quote]) {
      if (side.address === d.mint && side.symbol) return side.symbol;
    }
  }
  return d.symbol;
}

/**
 * Log scale for USDC-side depth: 0 for the smallest positive depth in `depths`,
 * 1 for the largest, so a few thousand dollars and several million both stay
 * visible. A depth of 0 (no USDC pool) maps to null. One distinct depth maps to 1.
 */
export function logDepthScale(depths: readonly number[]): (usd: number) => number | null {
  const pos = depths.filter((d) => d > 0);
  if (pos.length === 0) return () => null;
  const lo = Math.log10(Math.min(...pos));
  const hi = Math.log10(Math.max(...pos));
  return (usd) => {
    if (!(usd > 0)) return null;
    if (hi - lo < 1e-9) return 1;
    return Math.min(1, Math.max(0, (Math.log10(usd) - lo) / (hi - lo)));
  };
}
