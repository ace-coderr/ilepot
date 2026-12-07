import { escalatedTarget, windowMultiples, type BacktestConfig, type WindowMultiple } from './backtest';

export type RegimeFilter = 'all' | 'postFloat';

export interface SolveOptions {
  /** Share of historical windows that must cover the bill. Default 0.9. */
  targetCoverRate?: number;
  /** Which windows count. Default 'all'; 'postFloat' uses only windows starting on/after the float. */
  regime?: RegimeFilter;
}

export interface SolveResult {
  /** Smallest whole-naira monthly amount found that reaches the target cover rate. */
  monthlyNgn: number;
  achievedCoverRate: number;
  targetCoverRate: number;
  targetNgn: number;
  windows: number;
  iterations: number;
  regime: RegimeFilter;
}

function coverRateAt(multiples: readonly WindowMultiple[], monthly: number, targetNgn: number): number {
  let covered = 0;
  for (const m of multiples) if (m.endValuePerNaira * monthly >= targetNgn * (1 - 1e-12)) covered++;
  return covered / multiples.length;
}

/**
 * Plan solver: the monthly NGN contribution at which at least `targetCoverRate`
 * of historical windows cover the bill, found by bisection. Cover rate is
 * monotone non-decreasing in the contribution, so bisection is exact up to
 * the tolerance. Returns null when there is no usable history.
 */
export function solveMonthlyContribution(config: BacktestConfig, options: SolveOptions = {}): SolveResult | null {
  const targetCoverRate = options.targetCoverRate ?? 0.9;
  const regime = options.regime ?? 'all';
  if (!(targetCoverRate > 0 && targetCoverRate <= 1)) throw new Error('targetCoverRate must be in (0, 1]');

  const targetNgn = escalatedTarget(config.billNgn, config.months, config.yearlyEscalation);
  const all = windowMultiples(config).windows;
  const multiples = regime === 'postFloat' ? all.filter((w) => !w.preFloat) : all;
  if (multiples.length === 0) return null;

  // At hi every window covers: hi = target / (smallest multiple).
  let minMultiple = Infinity;
  for (const m of multiples) minMultiple = Math.min(minMultiple, m.endValuePerNaira);
  let lo = 0;
  let hi = targetNgn / minMultiple;
  let iterations = 0;
  // Invariant: coverRate(lo) < target ≤ coverRate(hi) (lo = 0 covers nothing).
  while (hi - lo > 1 && iterations < 200) {
    const mid = (lo + hi) / 2;
    if (coverRateAt(multiples, mid, targetNgn) >= targetCoverRate) hi = mid;
    else lo = mid;
    iterations++;
  }
  // The true threshold lies in (lo, hi] with hi - lo ≤ 1: pick the smallest whole naira that meets it.
  const candidate = Math.floor(lo) + 1;
  const monthlyNgn =
    candidate <= hi && coverRateAt(multiples, candidate, targetNgn) >= targetCoverRate ? candidate : Math.ceil(hi);
  return {
    monthlyNgn,
    achievedCoverRate: coverRateAt(multiples, monthlyNgn, targetNgn),
    targetCoverRate,
    targetNgn,
    windows: multiples.length,
    iterations,
    regime,
  };
}
