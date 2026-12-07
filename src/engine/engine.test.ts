/**
 * Engine tests. Every expected number below is computed by hand in the
 * comment next to it, not by running the engine.
 */
import { describe, expect, it } from 'vitest';
import {
  NAIRA_CASH,
  addMonths,
  applyCashOutRate,
  cashBaseline,
  cashOutGap,
  dayNumber,
  escalatedTarget,
  estimateExitDepth,
  median,
  priceOnOrBefore,
  quantile,
  runBacktest,
  solveMonthlyContribution,
  windowMultiples,
  type PricePoint,
} from './index';

describe('dates', () => {
  it('adds calendar months with month-end clamping', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29'); // leap year
    expect(addMonths('2023-01-31', 1)).toBe('2023-02-28');
    expect(addMonths('2024-11-15', 3)).toBe('2025-02-15'); // year rollover
    expect(addMonths('2024-03-31', -1)).toBe('2024-02-29');
    expect(addMonths('2024-05-10', 0)).toBe('2024-05-10');
  });
  it('counts days in UTC', () => {
    expect(dayNumber('1970-01-02')).toBe(1);
    expect(dayNumber('2024-04-01') - dayNumber('2024-01-01')).toBe(91); // 31 + 29 + 31
  });
});

describe('stats', () => {
  it('type-7 quantile', () => {
    // n=4, q=0.1: h = 3*0.1 = 0.3 → 1 + 0.3*(2-1) = 1.3
    expect(quantile([4, 1, 3, 2], 0.1)).toBeCloseTo(1.3, 12);
    // median of 1..4 = 2.5
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(quantile([7], 0.1)).toBe(7);
  });
});

describe('priceOnOrBefore', () => {
  const s: PricePoint[] = [
    { date: '2024-01-01', price: 10 },
    { date: '2024-01-05', price: 20 },
  ];
  it('uses exact or latest earlier close within staleness', () => {
    expect(priceOnOrBefore(s, '2024-01-05', 0)).toBe(20);
    expect(priceOnOrBefore(s, '2024-01-03', 2)).toBe(10); // 2 days stale: allowed
    expect(priceOnOrBefore(s, '2024-01-04', 2)).toBeNull(); // 3 days stale: refused
    expect(priceOnOrBefore(s, '2023-12-31', 10)).toBeNull(); // never looks forward
  });
});

// Fixture A: closes only on the 1st of each month; maxStaleDays = 0 means only
// start dates on the 1st can be priced.
//   2024-01-01: 100   2024-02-01: 200   2024-03-01: 50   2024-04-01: 100
const A: PricePoint[] = [
  { date: '2024-01-01', price: 100 },
  { date: '2024-02-01', price: 200 },
  { date: '2024-03-01', price: 50 },
  { date: '2024-04-01', price: 100 },
];

describe('coverage backtest (fixture A, 2 monthly contributions)', () => {
  const base = { series: { a: A }, weights: { a: 1 }, months: 2, billNgn: 2000, maxStaleDays: 0 };

  it('computes per-naira window multiples by hand', () => {
    const { windows, skipped } = windowMultiples(base);
    // Window 2024-01-01: buy at 100 and 200, value at 50 on 2024-03-01:
    //   50/100 + 50/200 = 0.5 + 0.25 = 0.75
    // Window 2024-02-01: buy at 200 and 50, value at 100 on 2024-04-01:
    //   100/200 + 100/50 = 0.5 + 2 = 2.5
    expect(windows.map((w) => [w.start, w.end])).toEqual([
      ['2024-01-01', '2024-03-01'],
      ['2024-02-01', '2024-04-01'],
    ]);
    expect(windows[0]!.endValuePerNaira).toBeCloseTo(0.75, 12);
    expect(windows[1]!.endValuePerNaira).toBeCloseTo(2.5, 12);
    // Starts 2024-01-02 .. 2024-01-31 (30 days) have no close: skipped.
    expect(skipped).toBe(30);
  });

  it('summarises cover rate, worst shortfall, p10, median and independent sample size', () => {
    const r = runBacktest({ ...base, monthlyContributionNgn: 1000 });
    // End values: 1000*0.75 = 750 and 1000*2.5 = 2500; target 2000.
    expect(r.targetNgn).toBe(2000);
    expect(r.contributedNgn).toBe(2000);
    const s = r.all!;
    expect(s.windows).toBe(2);
    expect(s.coverRate).toBe(0.5); // only 2500 ≥ 2000
    expect(s.worstWindowStart).toBe('2024-01-01');
    expect(s.worstShortfallNgn).toBeCloseTo(1250, 9); // 2000 - 750
    expect(s.worstShortfallPct).toBeCloseTo(0.625, 12); // 1 - 750/2000
    expect(s.worstRatio).toBeCloseTo(0.375, 12);
    // p10 of [750, 2500]: h = 0.1 → 750 + 0.1*1750 = 925
    expect(s.p10EndValueNgn).toBeCloseTo(925, 9);
    // median: (750 + 2500)/2 = 1625
    expect(s.medianEndValueNgn).toBeCloseTo(1625, 9);
    expect(s.medianRatio).toBeCloseTo(0.8125, 12);
    // History used: 2024-01-01 → 2024-04-01 = 91 days.
    expect(s.historySpanDays).toBe(91);
    expect(s.independentYears).toBe(0); // under a year of evidence
    // Window length 2 months = 60.875 days → floor(91 / 60.875) = 1 independent window.
    expect(s.independentWindows).toBe(1);
    // Both windows start after the float.
    expect(r.preFloat).toBeNull();
    expect(r.postFloat!.windows).toBe(2);
  });

  it('mixes naira cash at a constant price of 1', () => {
    const r = runBacktest({ ...base, weights: { a: 0.5, [NAIRA_CASH]: 0.5 }, monthlyContributionNgn: 1000 });
    // Cash part per naira: 0.5 * 2 contributions = 1.0
    // Window 1: 1.0 + 0.5*0.75 = 1.375 → 1375; window 2: 1.0 + 0.5*2.5 = 2.25 → 2250
    expect(r.windows[0]!.endValueNgn).toBeCloseTo(1375, 9);
    expect(r.windows[1]!.endValueNgn).toBeCloseTo(2250, 9);
  });

  it('applies yearly escalation to the bill', () => {
    // 2000 * 1.21^(2/12) for a 2-month horizon
    const r = runBacktest({ ...base, yearlyEscalation: 0.21, monthlyContributionNgn: 1000 });
    expect(r.targetNgn).toBeCloseTo(2000 * Math.pow(1.21, 2 / 12), 9);
    expect(escalatedTarget(1000, 24, 0.1)).toBeCloseTo(1210, 9); // 1000 * 1.1^2
  });

  it('rejects bad inputs', () => {
    expect(() => runBacktest({ ...base, weights: { a: 0.6 }, monthlyContributionNgn: 1 })).toThrow(/sum to 1/);
    expect(() => runBacktest({ ...base, weights: { [NAIRA_CASH]: 1 }, monthlyContributionNgn: 1 })).toThrow(
      /cashBaseline/,
    );
    expect(() => runBacktest({ ...base, months: 0, monthlyContributionNgn: 1 })).toThrow(/months/);
    expect(() =>
      runBacktest({
        ...base,
        series: { a: [A[1]!, A[0]!] },
        monthlyContributionNgn: 1,
      }),
    ).toThrow(/ascending/);
  });
});

describe('data gaps never count as evidence', () => {
  // Mirrors CoinGecko's real USDC/NGN history shape: a short early stretch, a
  // gap of almost two years, then continuous data.
  const s: PricePoint[] = [
    '2018-10-01',
    '2018-11-01',
    '2018-12-01',
    '2020-10-01',
    '2020-11-01',
    '2020-12-01',
    '2021-01-01',
  ].map((date) => ({ date, price: 100 }));
  it('measures span and independence over contiguous segments only', () => {
    const r = runBacktest({
      series: { a: s },
      weights: { a: 1 },
      months: 1,
      billNgn: 1,
      maxStaleDays: 0,
      monthlyContributionNgn: 1,
    });
    // Windows: 2018-10-01, 2018-11-01, 2020-10-01, 2020-11-01, 2020-12-01. None spans the gap.
    expect(r.windows.map((w) => w.start)).toEqual(['2018-10-01', '2018-11-01', '2020-10-01', '2020-11-01', '2020-12-01']);
    const a = r.all!;
    // Segment 1: 2018-10-01 → 2018-12-01 = 61 days. Segment 2: 2020-10-01 → 2021-01-01 = 92 days.
    expect(a.historySegments).toBe(2);
    expect(a.historySpanDays).toBe(153); // not the ~823 calendar days from first start to last end
    // 1-month window = 30.4375 days: floor(61/30.4375) = 2, floor(92/30.4375) = 3.
    expect(a.independentWindows).toBe(5);
    expect(a.independentYears).toBe(0);
  });
});

describe('naira float regime flag', () => {
  // Monthly closes around the 14 June 2023 float, all at 100 (value irrelevant here).
  const s: PricePoint[] = ['2023-05-14', '2023-06-13', '2023-06-14', '2023-07-14', '2023-08-14'].map((date) => ({
    date,
    price: 100,
  }));
  it('flags windows starting before 2023-06-14', () => {
    const r = runBacktest({
      series: { a: s },
      weights: { a: 1 },
      months: 1,
      billNgn: 1,
      maxStaleDays: 0,
      monthlyContributionNgn: 1,
    });
    // Valid starts: 05-14 (end 06-14), 06-14 (end 07-14), 07-14 (end 08-14).
    // 06-13 → end 07-13 has no close with maxStaleDays 0 → skipped.
    expect(r.windows.map((w) => [w.start, w.preFloat])).toEqual([
      ['2023-05-14', true],
      ['2023-06-14', false],
      ['2023-07-14', false],
    ]);
    expect(r.preFloat!.windows).toBe(1);
    expect(r.postFloat!.windows).toBe(2);
  });
});

describe('cash baseline', () => {
  it('holds naira with the bill escalating', () => {
    // Bill 1,200,000 escalating 10%/yr over 24 months → 1,200,000 * 1.21 = 1,452,000
    const b = cashBaseline({ billNgn: 1_200_000, months: 24, yearlyEscalation: 0.1, monthlyContributionNgn: 50_000 });
    expect(b.targetNgn).toBeCloseTo(1_452_000, 6);
    expect(b.contributedNgn).toBe(1_200_000); // 50,000 * 24
    expect(b.covered).toBe(false);
    expect(b.shortfallNgn).toBeCloseTo(252_000, 6);
    expect(b.requiredMonthlyNgn).toBeCloseTo(60_500, 6); // 1,452,000 / 24
  });
});

describe('plan solver (bisection)', () => {
  const base = { series: { a: A }, weights: { a: 1 }, months: 2, billNgn: 2000, maxStaleDays: 0 };
  it('finds the smallest whole-naira amount for the target cover rate', () => {
    // Multiples 0.75 and 2.5, target 2000.
    // 50% cover needs the 2.5 window: 2000/2.5 = 800 exactly.
    expect(solveMonthlyContribution(base, { targetCoverRate: 0.5 })!.monthlyNgn).toBe(800);
    // 90% of 2 windows needs both: 2000/0.75 = 2666.67 → 2667.
    const r = solveMonthlyContribution(base)!;
    expect(r.targetCoverRate).toBe(0.9);
    expect(r.monthlyNgn).toBe(2667);
    expect(r.achievedCoverRate).toBe(1);
    // One naira less must fall short.
    const below = runBacktest({ ...base, monthlyContributionNgn: 2666 });
    expect(below.all!.coverRate).toBe(0.5);
  });

  it('matches the exact order statistic on a longer daily fixture', () => {
    // Deterministic daily series: price = 100 * (1 + 0.3*sin(day/17)) over ~3 years.
    const series: PricePoint[] = [];
    const start = dayNumber('2021-01-01');
    for (let d = 0; d < 1100; d++) {
      const date = new Date((start + d) * 86_400_000).toISOString().slice(0, 10);
      series.push({ date, price: 100 * (1 + 0.3 * Math.sin(d / 17)) });
    }
    const cfg = { series: { a: series }, weights: { a: 1 }, months: 12, billNgn: 1_000_000, yearlyEscalation: 0.15 };
    const target = escalatedTarget(1_000_000, 12, 0.15);
    const required = windowMultiples(cfg)
      .windows.map((w) => target / w.endValuePerNaira)
      .sort((x, y) => x - y);
    const k = Math.ceil(0.9 * required.length);
    const exact = Math.ceil(required[k - 1]! - 1e-9);
    expect(solveMonthlyContribution(cfg)!.monthlyNgn).toBe(exact);
  });

  it('can restrict to post-float windows', () => {
    const r = solveMonthlyContribution(
      { series: { a: A }, weights: { a: 1 }, months: 2, billNgn: 2000, maxStaleDays: 0 },
      { regime: 'postFloat' },
    );
    expect(r!.regime).toBe('postFloat');
    expect(r!.windows).toBe(2);
  });
});

describe('exit depth (quote-side reserves)', () => {
  it('uses only USDC-side reserves with a labelled constant-product model', () => {
    const e = estimateExitDepth(10_000, [
      { poolAddress: 'p1', dexId: 'raydium', quoteSideUsd: 60_000, concentrated: false },
      { poolAddress: 'p2', dexId: 'raydium', quoteSideUsd: 40_000, concentrated: false },
    ]);
    // Q = 100,000; impact = 10,000 / 110,000 = 0.090909...; out = 100,000*10,000/110,000 = 9090.909...
    expect(e.quoteSideUsd).toBe(100_000);
    expect(e.priceImpact).toBeCloseTo(1 / 11, 12);
    expect(e.expectedOutUsd).toBeCloseTo(9090.909090909, 6);
    expect(e.method).toBe('cpmm-equivalent-quote-side');
    expect(e.label).toMatch(/not a quote/);
    expect(e.includesConcentrated).toBe(false);
  });
  it('reports no depth for one-sided pools and flags CLMM', () => {
    const none = estimateExitDepth(500, [{ poolAddress: 'p', dexId: 'x', quoteSideUsd: 0, concentrated: false }]);
    expect(none.noDepth).toBe(true);
    expect(none.priceImpact).toBe(1);
    const clmm = estimateExitDepth(100, [
      { poolAddress: 'p', dexId: 'orca', quoteSideUsd: 1_000_000, concentrated: true },
    ]);
    expect(clmm.includesConcentrated).toBe(true);
    expect(clmm.caveats.join(' ')).toMatch(/concentrated/i);
  });
});

describe('cash-out rate override', () => {
  it('computes the gap and re-prices dollar holdings', () => {
    const g = cashOutGap(1500, 1400);
    expect(g.gapPct).toBeCloseTo(-1 / 15, 12); // 1400/1500 - 1
    expect(g.gapNgnPerUsd).toBe(-100);
    // ₦1,500,000 at 1500/USD = $1000 → at 1400/USD = ₦1,400,000
    expect(applyCashOutRate(1_500_000, 1500, 1400)).toBeCloseTo(1_400_000, 6);
    expect(() => cashOutGap(0, 1400)).toThrow();
  });
});
