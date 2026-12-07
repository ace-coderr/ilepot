/**
 * Exit depth: how much a pot of a given USD size would move the price if sold
 * on Solana into USDC, estimated from pool reserves.
 *
 * Only the QUOTE side (the USDC you receive) is used. A pool's headline
 * reserve_in_usd counts both sides and can be one-sided: a pool holding $1m of
 * a gold token and $2k of USDC reports ~$1m of liquidity but can only pay out
 * $2k. Selling is bounded by the side you are paid from.
 */

export interface QuoteSidePool {
  poolAddress: string;
  dexId: string;
  /** USD value of the USDC side of the pool (what a seller can be paid from). */
  quoteSideUsd: number;
  /** True for concentrated-liquidity pools (CLMM/DLMM/Whirlpool), 'unknown' if not determinable. */
  concentrated: boolean | 'unknown';
}

export const EXIT_DEPTH_METHOD = 'cpmm-equivalent-quote-side' as const;

export const EXIT_DEPTH_LABEL =
  'Estimate, not a quote. Treats the summed USDC-side reserves of the listed pools as one constant-product ' +
  '(x·y=k) pool with balanced sides. Concentrated-liquidity pools can be deeper near the current price or ' +
  'run out of range sooner; a real routed swap quote can differ.';

export interface ExitDepthEstimate {
  method: typeof EXIT_DEPTH_METHOD;
  label: string;
  potUsd: number;
  quoteSideUsd: number;
  /** Fractional price impact, 0..1, e.g. 0.012 = 1.2%. */
  priceImpact: number;
  /** USDC expected out under the model. */
  expectedOutUsd: number;
  poolsUsed: number;
  /** No USDC-side depth at all: the pot cannot be exited on-chain to USDC from these pools. */
  noDepth: boolean;
  includesConcentrated: boolean;
  caveats: string[];
}

/**
 * Constant-product sell of `s` (USD at spot) into a pool whose quote side is Q
 * and whose base side is worth Q at spot: out = Q·s/(Q+s), impact = s/(Q+s).
 * For several constant-product pools at the same spot price, the optimal split
 * is equivalent to one pool with Q = ΣQᵢ, so reserves are summed.
 */
export function estimateExitDepth(potUsd: number, pools: readonly QuoteSidePool[]): ExitDepthEstimate {
  if (!(potUsd >= 0) || !Number.isFinite(potUsd)) throw new Error('potUsd must be a finite number ≥ 0');
  const usable = pools.filter((p) => Number.isFinite(p.quoteSideUsd) && p.quoteSideUsd > 0);
  const q = usable.reduce((sum, p) => sum + p.quoteSideUsd, 0);
  const includesConcentrated = usable.some((p) => p.concentrated !== false);
  const caveats: string[] = [];
  if (includesConcentrated) {
    caveats.push('Includes concentrated-liquidity pools; the constant-product figure is an approximation for them.');
  }
  if (q === 0) {
    return {
      method: EXIT_DEPTH_METHOD,
      label: EXIT_DEPTH_LABEL,
      potUsd,
      quoteSideUsd: 0,
      priceImpact: potUsd > 0 ? 1 : 0,
      expectedOutUsd: 0,
      poolsUsed: 0,
      noDepth: true,
      includesConcentrated,
      caveats: [...caveats, 'No USDC-side reserves found in the snapshot pools.'],
    };
  }
  if (potUsd > q * 0.1) {
    caveats.push('Pot exceeds 10% of USDC-side depth; impact is large and the estimate is rough.');
  }
  return {
    method: EXIT_DEPTH_METHOD,
    label: EXIT_DEPTH_LABEL,
    potUsd,
    quoteSideUsd: q,
    priceImpact: potUsd / (q + potUsd),
    expectedOutUsd: (q * potUsd) / (q + potUsd),
    poolsUsed: usable.length,
    noDepth: false,
    includesConcentrated,
    caveats,
  };
}
