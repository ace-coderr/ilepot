import { addDays, addMonths, dayNumber } from './dates';
import { assertSeries, priceOnOrBefore, type PricePoint } from './series';
import { quantile } from './stats';

/** Pseudo-asset: naira held as cash. Price is 1 NGN per unit on every date. */
export const NAIRA_CASH = 'ngn-cash';

/**
 * The Central Bank of Nigeria unified the FX windows and let the naira float
 * on 14 June 2023. NGN prices before that date reflect a managed official
 * rate, a different regime from today's, so windows starting earlier are flagged.
 */
export const NAIRA_FLOAT_DATE = '2023-06-14';

export const REGIME_NOTE =
  'Windows starting before the 14 June 2023 naira float priced the naira at a managed official rate. ' +
  'They are reported separately and should not be read as evidence about the floating-rate regime.';

export interface BacktestConfig {
  /** NGN price history per asset id, ascending daily closes. */
  series: Readonly<Record<string, readonly PricePoint[]>>;
  /** Portfolio weights by asset id (NAIRA_CASH allowed). Must be ≥ 0 and sum to 1. */
  weights: Readonly<Record<string, number>>;
  /**
   * Number of monthly contributions. Contribution k (k = 0..months-1) is made on
   * start + k months; the pot is valued on start + months (the due date).
   */
  months: number;
  /** The bill in today's naira. */
  billNgn: number;
  /** Optional yearly escalation of the bill over the saving horizon, e.g. 0.2 for +20%/yr. */
  yearlyEscalation?: number;
  /** Max age of the latest close used when a date has no close of its own. Default 3 days. */
  maxStaleDays?: number;
  /** Distance between consecutive historical start dates. Default 1 (every day). */
  stepDays?: number;
}

export interface WindowMultiple {
  start: string;
  end: string;
  /** End value in NGN of contributing 1 NGN per month (value is linear in the contribution). */
  endValuePerNaira: number;
  preFloat: boolean;
}

export interface WindowResult extends WindowMultiple {
  contributedNgn: number;
  endValueNgn: number;
  targetNgn: number;
  /** endValue / target. 1 means exactly covered. */
  ratio: number;
  covered: boolean;
}

export interface CoverageSummary {
  /** Number of start dates tested. These windows OVERLAP: this is not a sample size. */
  windows: number;
  coverRate: number;
  worstRatio: number;
  worstWindowStart: string;
  /** Naira short of the bill in the worst window (0 if every window covered). */
  worstShortfallNgn: number;
  /** Shortfall as a fraction of the bill in the worst window (0 if covered). */
  worstShortfallPct: number;
  p10EndValueNgn: number;
  medianEndValueNgn: number;
  p10Ratio: number;
  medianRatio: number;
  firstStart: string;
  lastStart: string;
  lastEnd: string;
  /** Days of history the windows draw on (union of window intervals; data gaps excluded). */
  historySpanDays: number;
  /** Contiguous stretches of history (more than 1 when the data has a gap). */
  historySegments: number;
  /** Whole years of contiguous history: the honest count of independent years of evidence. */
  independentYears: number;
  /** Non-overlapping windows that fit in that history. */
  independentWindows: number;
}

export interface BacktestResult {
  targetNgn: number;
  contributedNgn: number;
  monthlyContributionNgn: number;
  all: CoverageSummary | null;
  postFloat: CoverageSummary | null;
  preFloat: CoverageSummary | null;
  windows: WindowResult[];
  /** Start dates skipped because an asset had no close within maxStaleDays. */
  skippedWindows: number;
  regimeNote: string;
}

const WEIGHT_EPS = 1e-9;

/** Bill after yearly escalation over `months` months. */
export function escalatedTarget(billNgn: number, months: number, yearlyEscalation = 0): number {
  if (!(billNgn > 0)) throw new Error('billNgn must be > 0');
  if (!(yearlyEscalation > -1)) throw new Error('yearlyEscalation must be > -1');
  return billNgn * Math.pow(1 + yearlyEscalation, months / 12);
}

function validate(config: BacktestConfig): string[] {
  const { weights, months, series } = config;
  if (!Number.isInteger(months) || months < 1) throw new Error('months must be an integer ≥ 1');
  const entries = Object.entries(weights);
  let sum = 0;
  for (const [id, w] of entries) {
    if (!Number.isFinite(w) || w < 0) throw new Error(`weight for ${id} must be ≥ 0`);
    sum += w;
  }
  if (Math.abs(sum - 1) > WEIGHT_EPS) throw new Error(`weights must sum to 1 (got ${sum})`);
  const used = entries.filter(([id, w]) => w > 0 && id !== NAIRA_CASH).map(([id]) => id);
  if (used.length === 0) {
    throw new Error('mix has no market asset; use cashBaseline() for an all-cash plan');
  }
  for (const id of used) {
    const s = series[id];
    if (!s || s.length === 0) throw new Error(`no price series for ${id}`);
    assertSeries(s, id);
  }
  const step = config.stepDays ?? 1;
  if (!Number.isInteger(step) || step < 1) throw new Error('stepDays must be an integer ≥ 1');
  return used;
}

/**
 * For every historical start date, the end value of contributing 1 NGN per
 * month. Because the dollar-cost-averaged end value is linear in the monthly
 * amount, every coverage question reduces to these multiples.
 */
export function windowMultiples(config: BacktestConfig): { windows: WindowMultiple[]; skipped: number } {
  const used = validate(config);
  const maxStale = config.maxStaleDays ?? 3;
  const step = config.stepDays ?? 1;
  const cashWeight = config.weights[NAIRA_CASH] ?? 0;

  const firstStart = used.map((id) => config.series[id]![0]!.date).sort().at(-1)!;
  const lastData = used.map((id) => config.series[id]!.at(-1)!.date).sort()[0]!;

  const windows: WindowMultiple[] = [];
  let skipped = 0;
  for (let start = firstStart; ; start = addDays(start, step)) {
    const end = addMonths(start, config.months);
    if (dayNumber(end) > dayNumber(lastData)) break;

    let value = cashWeight * config.months; // cash: 1 NGN per NGN, no interest
    let ok = true;
    for (const id of used) {
      const s = config.series[id]!;
      const w = config.weights[id]!;
      const endPrice = priceOnOrBefore(s, end, maxStale);
      if (endPrice === null) {
        ok = false;
        break;
      }
      for (let k = 0; k < config.months && ok; k++) {
        const p = priceOnOrBefore(s, addMonths(start, k), maxStale);
        if (p === null) ok = false;
        else value += (w * endPrice) / p;
      }
      if (!ok) break;
    }
    if (!ok) {
      skipped++;
      continue;
    }
    windows.push({ start, end, endValuePerNaira: value, preFloat: start < NAIRA_FLOAT_DATE });
  }
  return { windows, skipped };
}

function isCovered(endValue: number, target: number): boolean {
  // tolerate floating-point noise of one part in 1e12
  return endValue >= target * (1 - 1e-12);
}

export function summarize(windows: readonly WindowResult[], months: number): CoverageSummary | null {
  if (windows.length === 0) return null;
  let worst = windows[0]!;
  let covered = 0;
  for (const w of windows) {
    if (w.covered) covered++;
    if (w.ratio < worst.ratio) worst = w;
  }
  const endValues = windows.map((w) => w.endValueNgn);
  const ratios = windows.map((w) => w.ratio);
  const firstStart = windows[0]!.start;
  const last = windows.at(-1)!;
  // Merge the [start, end] intervals the windows cover. A gap in the data
  // (no window can span it) splits the history into segments; the gap itself
  // is never counted as evidence.
  const segments: Array<[number, number]> = [];
  for (const w of windows) {
    const s = dayNumber(w.start);
    const e = dayNumber(w.end);
    const seg = segments.at(-1);
    if (seg && s <= seg[1]) seg[1] = Math.max(seg[1], e);
    else segments.push([s, e]);
  }
  const windowDays = (months * 365.25) / 12;
  const historySpanDays = segments.reduce((sum, [s, e]) => sum + (e - s), 0);
  const independentYears = segments.reduce((sum, [s, e]) => sum + Math.floor((e - s) / 365.25), 0);
  const independentWindows = segments.reduce((sum, [s, e]) => sum + Math.floor((e - s) / windowDays), 0);
  return {
    windows: windows.length,
    coverRate: covered / windows.length,
    worstRatio: worst.ratio,
    worstWindowStart: worst.start,
    worstShortfallNgn: Math.max(0, worst.targetNgn - worst.endValueNgn),
    worstShortfallPct: Math.max(0, 1 - worst.ratio),
    p10EndValueNgn: quantile(endValues, 0.1),
    medianEndValueNgn: quantile(endValues, 0.5),
    p10Ratio: quantile(ratios, 0.1),
    medianRatio: quantile(ratios, 0.5),
    firstStart,
    lastStart: last.start,
    lastEnd: last.end,
    historySpanDays,
    historySegments: segments.length,
    independentYears,
    independentWindows,
  };
}

/** Applies a monthly contribution to precomputed window multiples. */
export function evaluate(
  multiples: readonly WindowMultiple[],
  months: number,
  monthlyContributionNgn: number,
  targetNgn: number,
): WindowResult[] {
  return multiples.map((m) => {
    const endValueNgn = m.endValuePerNaira * monthlyContributionNgn;
    return {
      ...m,
      contributedNgn: monthlyContributionNgn * months,
      endValueNgn,
      targetNgn,
      ratio: endValueNgn / targetNgn,
      covered: isCovered(endValueNgn, targetNgn),
    };
  });
}

/**
 * Coverage backtest: for every historical start date, dollar-cost-average
 * `monthlyContributionNgn` into the weighted mix for `months` months and compare
 * the NGN value on the due date to the (optionally escalated) bill.
 * No fees, spreads or taxes are modelled.
 */
export function runBacktest(config: BacktestConfig & { monthlyContributionNgn: number }): BacktestResult {
  if (!(config.monthlyContributionNgn > 0)) throw new Error('monthlyContributionNgn must be > 0');
  const targetNgn = escalatedTarget(config.billNgn, config.months, config.yearlyEscalation);
  const { windows: multiples, skipped } = windowMultiples(config);
  const windows = evaluate(multiples, config.months, config.monthlyContributionNgn, targetNgn);
  return {
    targetNgn,
    contributedNgn: config.monthlyContributionNgn * config.months,
    monthlyContributionNgn: config.monthlyContributionNgn,
    all: summarize(windows, config.months),
    postFloat: summarize(
      windows.filter((w) => !w.preFloat),
      config.months,
    ),
    preFloat: summarize(
      windows.filter((w) => w.preFloat),
      config.months,
    ),
    windows,
    skippedWindows: skipped,
    regimeNote: REGIME_NOTE,
  };
}

export interface CashBaselineInput {
  billNgn: number;
  months: number;
  yearlyEscalation?: number;
  monthlyContributionNgn: number;
}

export interface CashBaselineResult {
  targetNgn: number;
  contributedNgn: number;
  covered: boolean;
  shortfallNgn: number;
  /** Monthly naira needed for cash alone to meet the escalated bill. */
  requiredMonthlyNgn: number;
}

/**
 * Baseline: naira held as cash (no interest, no inflation hedge) while the bill
 * escalates. Deterministic, so it needs no price history.
 */
export function cashBaseline(input: CashBaselineInput): CashBaselineResult {
  if (!Number.isInteger(input.months) || input.months < 1) throw new Error('months must be an integer ≥ 1');
  if (!(input.monthlyContributionNgn >= 0)) throw new Error('monthlyContributionNgn must be ≥ 0');
  const targetNgn = escalatedTarget(input.billNgn, input.months, input.yearlyEscalation);
  const contributedNgn = input.monthlyContributionNgn * input.months;
  return {
    targetNgn,
    contributedNgn,
    covered: isCovered(contributedNgn, targetNgn),
    shortfallNgn: Math.max(0, targetNgn - contributedNgn),
    requiredMonthlyNgn: targetNgn / input.months,
  };
}
