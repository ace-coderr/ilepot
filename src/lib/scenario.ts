import {
  NAIRA_CASH,
  cashBaseline,
  runBacktest,
  solveMonthlyContribution,
  type BacktestResult,
  type CashBaselineResult,
  type PricePoint,
  type SolveResult,
  type WindowResult,
} from '../engine';

/**
 * Before this date CoinGecko's per-date /coins/{id}/history endpoint has no
 * NGN price; NGN values come only from market_chart/range (single source).
 * See docs/verification.md and docs/audit.md.
 */
export const SINGLE_SOURCE_BEFORE = '2020-10-15';
/** Default first start date for backtests: the first full month of cross-checked NGN data. */
export const DEFAULT_HISTORY_START = '2020-11-01';

export type MarketAsset = 'usd-coin' | 'pax-gold' | 'tether-gold' | 'solana';
export type AssetKey = typeof NAIRA_CASH | MarketAsset;

export interface AssetInfo {
  key: AssetKey;
  label: string;
  short: string;
  /** CoinGecko id whose NGN history prices this choice (null for cash). */
  historyId: MarketAsset | null;
  note?: string;
}

export const ASSETS: Record<AssetKey, AssetInfo> = {
  'ngn-cash': { key: 'ngn-cash', label: 'Naira cash', short: '₦ cash', historyId: null },
  'usd-coin': { key: 'usd-coin', label: 'USDC', short: 'USDC', historyId: 'usd-coin' },
  'pax-gold': {
    key: 'pax-gold',
    label: 'Tokenized gold',
    short: 'Gold',
    historyId: 'pax-gold',
    note: 'Priced with PAXG (pax-gold) NGN history, the longest gold series on CoinGecko.',
  },
  'tether-gold': {
    key: 'tether-gold',
    label: 'Gold (XAUT proxy)',
    short: 'XAUT',
    historyId: 'tether-gold',
    note: 'Priced with XAUT (tether-gold) NGN history. The Solana token is XAUt0, a different CoinGecko id.',
  },
  solana: { key: 'solana', label: 'SOL', short: 'SOL', historyId: 'solana' },
};

export const MARKET_ASSETS: MarketAsset[] = ['usd-coin', 'pax-gold', 'tether-gold', 'solana'];

/** Keeps points on or after `from` (YYYY-MM-DD). */
export function trimSeries(series: readonly PricePoint[], from: string | null): PricePoint[] {
  return from ? series.filter((p) => p.date >= from) : [...series];
}

export interface ScenarioInput {
  series: Partial<Record<MarketAsset, readonly PricePoint[]>>;
  asset: AssetKey;
  months: number;
  billNgn: number;
  escalation: number;
  monthlyNgn: number;
  /** When false (default) history before DEFAULT_HISTORY_START is not used. */
  includeSingleSource?: boolean;
}

export type ScenarioOutcome =
  | { kind: 'market'; result: BacktestResult; from: string | null }
  | { kind: 'cash'; result: CashBaselineResult }
  | { kind: 'error'; message: string };

function historyFor(input: Pick<ScenarioInput, 'series' | 'asset' | 'includeSingleSource'>) {
  const info = ASSETS[input.asset];
  if (!info.historyId) return { ok: true as const, series: null, from: null };
  const raw = input.series[info.historyId];
  if (!raw || raw.length === 0) {
    return {
      ok: false as const,
      message: `No NGN price history is loaded for ${info.label}, so it cannot be backtested right now.`,
    };
  }
  const from = input.includeSingleSource ? null : DEFAULT_HISTORY_START;
  return { ok: true as const, series: trimSeries(raw, from), from };
}

/** Runs the engine for one asset and turns every engine refusal into an honest message. */
export function runScenario(input: ScenarioInput): ScenarioOutcome {
  if (!(input.billNgn > 0)) return { kind: 'error', message: 'Enter a bill above ₦0.' };
  if (!(input.monthlyNgn > 0)) return { kind: 'error', message: 'Enter a monthly amount above ₦0.' };
  if (!Number.isInteger(input.months) || input.months < 1) {
    return { kind: 'error', message: 'The plan needs at least one monthly contribution.' };
  }
  if (input.asset === NAIRA_CASH) {
    return {
      kind: 'cash',
      result: cashBaseline({
        billNgn: input.billNgn,
        months: input.months,
        yearlyEscalation: input.escalation,
        monthlyContributionNgn: input.monthlyNgn,
      }),
    };
  }
  const h = historyFor(input);
  if (!h.ok) return { kind: 'error', message: h.message };
  try {
    const result = runBacktest({
      series: { [input.asset]: h.series! },
      weights: { [input.asset]: 1 },
      months: input.months,
      billNgn: input.billNgn,
      yearlyEscalation: input.escalation,
      monthlyContributionNgn: input.monthlyNgn,
    });
    if (!result.all) return { kind: 'error', message: notEnoughHistory(input.months, h.series!) };
    return { kind: 'market', result, from: h.from };
  } catch (e) {
    return { kind: 'error', message: `The backtest could not run: ${(e as Error).message}` };
  }
}

export function notEnoughHistory(months: number, series: readonly PricePoint[]): string {
  const first = series[0]?.date;
  return `Not enough NGN history for a ${months}-month plan${first ? ` starting from ${first}` : ''}. Shorten the plan or include earlier, single-source data.`;
}

export type SolveOutcome =
  | { kind: 'market'; solve: SolveResult }
  | { kind: 'cash'; monthlyNgn: number; targetNgn: number }
  | { kind: 'error'; message: string };

/** Monthly amount that reaches `targetCoverRate` for one asset (cash: the exact escalated bill / months). */
export function solveScenario(
  input: Omit<ScenarioInput, 'monthlyNgn'> & { targetCoverRate?: number },
): SolveOutcome {
  if (!(input.billNgn > 0)) return { kind: 'error', message: 'Enter a bill above ₦0.' };
  if (!Number.isInteger(input.months) || input.months < 1) {
    return { kind: 'error', message: 'The plan needs at least one monthly contribution.' };
  }
  if (input.asset === NAIRA_CASH) {
    const b = cashBaseline({
      billNgn: input.billNgn,
      months: input.months,
      yearlyEscalation: input.escalation,
      monthlyContributionNgn: 0,
    });
    return { kind: 'cash', monthlyNgn: Math.ceil(b.requiredMonthlyNgn), targetNgn: b.targetNgn };
  }
  const h = historyFor(input);
  if (!h.ok) return { kind: 'error', message: h.message };
  try {
    const solve = solveMonthlyContribution(
      {
        series: { [input.asset]: h.series! },
        weights: { [input.asset]: 1 },
        months: input.months,
        billNgn: input.billNgn,
        yearlyEscalation: input.escalation,
      },
      { targetCoverRate: input.targetCoverRate ?? 0.9 },
    );
    if (!solve) return { kind: 'error', message: notEnoughHistory(input.months, h.series!) };
    return { kind: 'market', solve };
  } catch (e) {
    return { kind: 'error', message: `The solver could not run: ${(e as Error).message}` };
  }
}

export interface MonthBar {
  /** First start date in this calendar month that produced a window. */
  start: string;
  month: string; // YYYY-MM
  ratio: number;
  covered: boolean;
  preFloat: boolean;
}

/**
 * One bar per calendar month of start dates: the window that starts on the
 * earliest day of that month. Keeps daily backtests readable as a chart
 * without averaging away bad months.
 */
export function monthlyBars(windows: readonly WindowResult[]): MonthBar[] {
  const out: MonthBar[] = [];
  let last = '';
  for (const w of windows) {
    const month = w.start.slice(0, 7);
    if (month === last) continue;
    last = month;
    out.push({ start: w.start, month, ratio: w.ratio, covered: w.covered, preFloat: w.preFloat });
  }
  return out;
}

/** Evenly thins a series to at most `max` points, always keeping the first and last. */
export function downsample<T>(points: readonly T[], max: number): T[] {
  if (points.length <= max || max < 3) return [...points];
  const out: T[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(points[Math.round(i * step)]!);
  return out;
}
