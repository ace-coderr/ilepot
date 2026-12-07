import { useDeferredValue, useMemo } from 'react';
import { useSnapshot } from './data';
import { runScenario, solveScenario, type AssetKey, type ScenarioOutcome, type SolveOutcome } from '../lib/scenario';

export interface ScenarioArgs {
  asset: AssetKey;
  months: number;
  billNgn: number;
  escalation: number;
  monthlyNgn: number;
  includeSingleSource?: boolean;
}

/**
 * Runs the engine on the loaded snapshot. Inputs are deferred so typing stays
 * responsive while a daily backtest (thousands of windows) recomputes.
 */
export function useBacktest(args: ScenarioArgs): { outcome: ScenarioOutcome | null; pending: boolean } {
  const { series, loading } = useSnapshot();
  const deferred = useDeferredValue(args);
  const outcome = useMemo(
    () => (loading ? null : runScenario({ ...deferred, series })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading, series, deferred.asset, deferred.months, deferred.billNgn, deferred.escalation, deferred.monthlyNgn, deferred.includeSingleSource],
  );
  return { outcome, pending: deferred !== args };
}

export function useSolve(args: Omit<ScenarioArgs, 'monthlyNgn'> & { targetCoverRate?: number }): SolveOutcome | null {
  const { series, loading } = useSnapshot();
  const d = useDeferredValue(args);
  return useMemo(
    () => (loading ? null : solveScenario({ ...d, series })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loading, series, d.asset, d.months, d.billNgn, d.escalation, d.includeSingleSource, d.targetCoverRate],
  );
}

/** Naive monthly amount: the bill (escalated or not) split evenly, rounded up to the naira. */
export function evenSplit(billNgn: number, months: number): number {
  return months > 0 && billNgn > 0 ? Math.ceil(billNgn / months) : 0;
}
