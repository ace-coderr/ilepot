/**
 * backtest_cover and solve_plan: the site's scenario layer (src/lib/scenario.ts)
 * on the site's engine, with the same defaults the site uses.
 */
import { z } from 'zod';
import { NAIRA_FLOAT_DATE, REGIME_NOTE, type BacktestResult } from '../../../src/engine';
import { MAX_BILL_NGN, MAX_ESCALATION, MAX_MONTHS } from '../../../src/lib/bill';
import { ISSUER_MANAGED, goldProxy, rankGoldByDepth, suggestedGold, type MintDepth } from '../../../src/lib/derive';
import { formatUsd } from '../../../src/lib/format';
import {
  ASSETS,
  DEFAULT_HISTORY_START,
  SINGLE_SOURCE_BEFORE,
  runScenario,
  solveScenario,
  trimSeries,
  type AssetKey,
  type MarketAsset,
  type ScenarioInput,
} from '../../../src/lib/scenario';
import { safeId, safeSymbol, REPLACED } from '../sanitize';
import type { Snapshot } from '../snapshot';
import { ToolError, envelope, envelopeShape, footer, freshSnapshot, isoDate, limit, ngn, pct, type CallState, type ToolContext } from './common';

const ASSET_KEYS = ['ngn-cash', 'usd-coin', 'pax-gold', 'tether-gold', 'solana'] as const;

const billShape = {
  bill_ngn: z
    .number()
    .positive()
    .max(MAX_BILL_NGN)
    .describe('The bill in naira at today’s prices, e.g. 1200000 for ₦1.2m. Above 0 and at most ₦1 trillion.'),
  months: z
    .number()
    .int()
    .min(1)
    .max(MAX_MONTHS)
    .describe('Monthly contributions before the bill is due: a whole number from 1 to 120. The pot is valued one month after the last.'),
  escalation: z
    .number()
    .min(0)
    .max(MAX_ESCALATION)
    .default(0)
    .describe('Yearly increase of the bill as a fraction: 0.1 means the bill grows 10% a year. 0 to 1. Default 0.'),
  start_from: isoDate
    .optional()
    .describe(
      `First historical start date to test, YYYY-MM-DD. Default ${DEFAULT_HISTORY_START} (the site's default: the first full month of cross-checked NGN data). Dates before ${SINGLE_SOURCE_BEFORE} need single_source: true.`,
    ),
  single_source: z
    .boolean()
    .default(false)
    .describe(`Use NGN history from before ${SINGLE_SOURCE_BEFORE}, which comes from one CoinGecko endpoint only and could not be cross-checked. Default false, as on the site.`),
};

type BillArgs = { bill_ngn: number; months: number; escalation: number; start_from?: string; single_source: boolean };

/** The history window a call uses, and the series/flag to hand to the scenario layer so it trims exactly that. */
function historyWindow(args: BillArgs, snap: Snapshot): { from: string | null; latest: string } {
  const latest = Object.values(snap.history)
    .map((h) => h.latestDate)
    .sort()[0]!;
  if (args.start_from) {
    if (args.start_from < SINGLE_SOURCE_BEFORE && !args.single_source) {
      throw new ToolError(
        `start_from ${args.start_from} is before ${SINGLE_SOURCE_BEFORE}: NGN data before then is single-source (one CoinGecko endpoint, not cross-checked). Set single_source to true to use it, or start on or after ${SINGLE_SOURCE_BEFORE}.`,
      );
    }
    if (args.start_from > latest) {
      throw new ToolError(`start_from ${args.start_from} is after the snapshot's latest NGN close (${latest}). There is no history to test from that date.`);
    }
    return { from: args.start_from, latest };
  }
  return { from: args.single_source ? null : DEFAULT_HISTORY_START, latest };
}

/** Scenario input that makes runScenario/solveScenario use exactly `from` (the site path itself when from is the default). */
function scenarioSeries(snap: Snapshot, asset: AssetKey, from: string | null): Pick<ScenarioInput, 'series' | 'includeSingleSource'> {
  if (from === DEFAULT_HISTORY_START) return { series: snap.series, includeSingleSource: false };
  if (from === null) return { series: snap.series, includeSingleSource: true };
  const id = ASSETS[asset].historyId;
  return { series: id ? { ...snap.series, [id]: trimSeries(snap.series[id], from) } : snap.series, includeSingleSource: true };
}

const SINGLE_SOURCE_NOTE = `NGN data before ${SINGLE_SOURCE_BEFORE} is single-source: it exists in only one CoinGecko endpoint and could not be cross-checked. It is also from the managed-rate era. Results that lean on it need extra caution.`;
const OVERLAP_NOTE = 'Start dates are one day apart, so neighbouring windows share almost all their prices: "windows" is not a sample size. independentWindows is the honest count of non-overlapping plans.';

function caveatsFor(result: BacktestResult | null, from: string | null, assetNote: string | undefined, snap: Snapshot, asset: MarketAsset | null): string[] {
  const c: string[] = [];
  if (assetNote) c.push(assetNote);
  if (result?.preFloat) c.push(`${result.preFloat.windows} of ${result.all!.windows} windows start before the ${NAIRA_FLOAT_DATE} naira float. ${REGIME_NOTE}`);
  const first = asset ? snap.series[asset][0]?.date : null;
  if (asset && (from === null || from < SINGLE_SOURCE_BEFORE) && first && first < SINGLE_SOURCE_BEFORE) c.push(SINGLE_SOURCE_NOTE);
  if (result && result.skippedWindows > 0) c.push(`${result.skippedWindows} start dates were skipped because a price was more than 3 days stale.`);
  if (result) c.push(OVERLAP_NOTE, limit(snap, 'Short history.'));
  c.push(limit(snap, 'No costs.'));
  return c;
}

// ---------- backtest_cover ----------

const summarySchema = z.object({
  windows: z.number().describe('Start dates tested. They overlap: not a sample size.'),
  coverRate: z.number().describe('Share of start dates whose end value reached the bill (0..1).'),
  worstRatio: z.number(),
  worstWindowStart: z.string(),
  worstShortfallNgn: z.number().describe('Naira short of the bill in the worst window (0 if every window covered).'),
  worstShortfallPct: z.number(),
  p10EndValueNgn: z.number(),
  medianEndValueNgn: z.number(),
  p10Ratio: z.number(),
  medianRatio: z.number(),
  firstStart: z.string(),
  lastStart: z.string(),
  lastEnd: z.string(),
  historySpanDays: z.number(),
  historySegments: z.number(),
  independentYears: z.number(),
  independentWindows: z.number().describe('Non-overlapping windows that fit in the history: the honest count of independent outcomes.'),
});

export const backtestCoverInput = {
  ...billShape,
  asset: z
    .enum(ASSET_KEYS)
    .describe('What the monthly amount is saved in: ngn-cash (naira cash), usd-coin (USDC), pax-gold (tokenized gold, PAXG history), tether-gold (gold, XAUT history) or solana (SOL).'),
  monthly_ngn: z
    .number()
    .positive()
    .max(MAX_BILL_NGN)
    .optional()
    .describe('Naira saved each month. Default: the escalated bill split evenly over the months, rounded up to the naira (the site’s default).'),
};

export const backtestCoverOutput = {
  ...envelopeShape,
  inputs: z.object({
    billNgn: z.number(),
    months: z.number(),
    escalation: z.number(),
    asset: z.enum(ASSET_KEYS),
    startFrom: z.string().nullable().describe('First start date tested; null means all history, single-source included.'),
    singleSource: z.boolean(),
    monthlyNgn: z.number(),
    monthlyFrom: z.enum(['given', 'even split of the escalated bill']),
  }),
  asset: z.object({ key: z.enum(ASSET_KEYS), label: z.string(), pricedBy: z.string().nullable() }),
  kind: z.enum(['market', 'cash']),
  targetNgn: z.number().describe('The bill on its due date after the yearly increase.'),
  contributedNgn: z.number(),
  coverage: z
    .object({ all: summarySchema, postFloat: summarySchema.nullable(), preFloat: summarySchema.nullable() })
    .nullable()
    .describe('Market assets: the engine’s coverage summary for all windows, and split at the naira float. Null for naira cash.'),
  regimeFlag: z
    .object({ floatDate: z.string(), windowsStartingBeforeFloat: z.number(), flagged: z.boolean(), note: z.string() })
    .nullable(),
  skippedWindows: z.number().nullable(),
  cash: z.object({ covered: z.boolean(), shortfallNgn: z.number(), requiredMonthlyNgn: z.number() }).nullable(),
};

export async function backtestCover(args: z.infer<z.ZodObject<typeof backtestCoverInput>>, ctx: ToolContext, call: CallState) {
  const { snap, fresh } = await freshSnapshot(ctx, call);
  const { from } = historyWindow(args, snap);
  const info = ASSETS[args.asset];
  const cash = solveScenario({ series: snap.series, asset: 'ngn-cash', months: args.months, billNgn: args.bill_ngn, escalation: args.escalation });
  if (cash.kind !== 'cash') throw new ToolError(cash.kind === 'error' ? cash.message : 'The cash baseline could not be computed.');
  const monthly = args.monthly_ngn ?? cash.monthlyNgn;
  const out = runScenario({
    ...scenarioSeries(snap, args.asset, from),
    asset: args.asset,
    months: args.months,
    billNgn: args.bill_ngn,
    escalation: args.escalation,
    monthlyNgn: monthly,
  });
  if (out.kind === 'error') throw new ToolError(out.message);
  const inputs = {
    billNgn: args.bill_ngn,
    months: args.months,
    escalation: args.escalation,
    asset: args.asset,
    startFrom: info.historyId ? from : null,
    singleSource: args.single_source,
    monthlyNgn: monthly,
    monthlyFrom: args.monthly_ngn === undefined ? ('even split of the escalated bill' as const) : ('given' as const),
  };
  const asset = { key: args.asset, label: info.label, pricedBy: info.historyId };

  if (out.kind === 'cash') {
    const r = out.result;
    const caveats = ['Naira cash is exact: it holds its naira value, earns no interest here, and has no market risk or growth.', limit(snap, 'No costs.')];
    const structured = {
      ...envelope(ctx, fresh, caveats),
      inputs,
      asset,
      kind: 'cash' as const,
      targetNgn: r.targetNgn,
      contributedNgn: r.contributedNgn,
      coverage: null,
      regimeFlag: null,
      skippedWindows: null,
      cash: { covered: r.covered, shortfallNgn: r.shortfallNgn, requiredMonthlyNgn: r.requiredMonthlyNgn },
    };
    const text = [
      `Naira cash, ${ngn(monthly)} a month for ${args.months} months: ${ngn(r.contributedNgn)} against a bill of ${ngn(r.targetNgn)} on the due date.`,
      r.covered ? 'Covered exactly (cash has no market risk and no growth).' : `Short by ${ngn(r.shortfallNgn)}. Cash needs ${ngn(r.requiredMonthlyNgn)} a month.`,
      footer(fresh, caveats),
    ].join('\n');
    return { structured, text };
  }

  const r = out.result;
  const all = r.all!;
  const caveats = caveatsFor(r, from, info.note, snap, info.historyId);
  const pre = r.preFloat?.windows ?? 0;
  const structured = {
    ...envelope(ctx, fresh, caveats),
    inputs,
    asset,
    kind: 'market' as const,
    targetNgn: r.targetNgn,
    contributedNgn: r.contributedNgn,
    coverage: { all, postFloat: r.postFloat, preFloat: r.preFloat },
    regimeFlag: { floatDate: NAIRA_FLOAT_DATE, windowsStartingBeforeFloat: pre, flagged: pre > 0, note: REGIME_NOTE },
    skippedWindows: r.skippedWindows,
    cash: null,
  };
  const text = [
    `${info.label}, ${ngn(monthly)} a month for ${args.months} months against a bill of ${ngn(r.targetNgn)} on the due date, start dates from ${all.firstStart} to ${all.lastStart}:`,
    `- Cover rate: ${pct(all.coverRate)} of ${all.windows.toLocaleString('en-US')} start dates (overlapping windows).`,
    `- Worst shortfall: ${all.worstShortfallNgn > 0 ? `${ngn(all.worstShortfallNgn)} (${pct(all.worstShortfallPct)} of the bill), window starting ${all.worstWindowStart}` : 'none: every window covered the bill'}.`,
    `- End value, 10th percentile: ${ngn(all.p10EndValueNgn)}; median: ${ngn(all.medianEndValueNgn)}.`,
    `- Independent years: ${all.independentYears}; non-overlapping windows: ${all.independentWindows}.`,
    pre > 0
      ? `- Regime flag: ${pre} windows start before the ${NAIRA_FLOAT_DATE} naira float (cover rate ${pct(r.preFloat!.coverRate)}); after it: ${r.postFloat ? `${pct(r.postFloat.coverRate)} of ${r.postFloat.windows}` : 'no windows'}.`
      : `- Regime flag: no windows start before the ${NAIRA_FLOAT_DATE} naira float.`,
    footer(fresh, caveats),
  ].join('\n');
  return { structured, text };
}


// ---------- solve_plan ----------

const goldRowSchema = z.object({
  coinId: z.string(),
  symbol: z.string(),
  mint: z.string(),
  usdcDepthUsd: z.number(),
  usdcPools: z.number(),
  topPoolShare: z.number(),
  concentrated: z.union([z.boolean(), z.literal('unknown')]),
  issuerManaged: z.boolean(),
});

const rowSchema = z.object({
  option: z.enum(['ngn-cash', 'usd-coin', 'gold', 'solana']),
  label: z.string(),
  asset: z.enum(ASSET_KEYS),
  monthlyNgn: z.number().nullable().describe('Smallest whole-naira monthly amount that reached the target cover rate; null when it could not be solved (see error).'),
  achievedCoverRate: z.number().nullable(),
  windows: z.number().nullable(),
  exact: z.boolean().describe('True for naira cash, which needs no history.'),
  atSolvedAmount: z
    .object({
      coverRate: z.number(),
      worstShortfallNgn: z.number(),
      worstShortfallPct: z.number(),
      independentYears: z.number(),
      independentWindows: z.number(),
      windowsStartingBeforeFloat: z.number(),
    })
    .nullable()
    .describe('The backtest re-run at the solved amount, as the Plan page does before saving a plan.'),
  note: z.string().nullable(),
  error: z.string().nullable(),
});

export const solvePlanInput = {
  ...billShape,
  target_cover_rate: z
    .number()
    .min(0.01)
    .max(1)
    .default(0.9)
    .describe('Share of historical start dates that must cover the bill, 0.01 to 1. Default 0.9 (the site’s 90%).'),
  gold_mint: z
    .string()
    .trim()
    .min(32)
    .max(44)
    .optional()
    .describe('Solana mint of the gold token to plan with. Default: the engine’s suggestion (deepest USDC-side market that is not issuer-managed). Must be a verified gold mint in the snapshot.'),
};

export const solvePlanOutput = {
  ...envelopeShape,
  inputs: z.object({
    billNgn: z.number(),
    months: z.number(),
    escalation: z.number(),
    startFrom: z.string().nullable(),
    singleSource: z.boolean(),
    targetCoverRate: z.number(),
  }),
  targetNgn: z.number(),
  cashBaseline: z.object({ monthlyNgn: z.number(), targetNgn: z.number() }),
  rows: z.array(rowSchema),
  gold: z.object({
    suggested: goldRowSchema.nullable().describe('The engine’s pick by USDC-side depth (issuer-managed depth skipped).'),
    used: goldRowSchema.nullable(),
    pricedBy: z.enum(['pax-gold', 'tether-gold']),
    ranking: z.array(goldRowSchema).describe('Every verified gold mint, deepest USDC-side market first.'),
  }),
};

export function goldRow(d: MintDepth) {
  return {
    coinId: safeId(d.coinId) ?? REPLACED,
    symbol: safeSymbol(d.symbol) ?? REPLACED,
    mint: d.mint,
    usdcDepthUsd: d.usdcDepthUsd,
    usdcPools: d.usdcPools,
    topPoolShare: d.topPoolShare,
    concentrated: d.concentrated,
    issuerManaged: !!ISSUER_MANAGED[d.coinId],
  };
}

export async function solvePlan(args: z.infer<z.ZodObject<typeof solvePlanInput>>, ctx: ToolContext, call: CallState) {
  const { snap, fresh } = await freshSnapshot(ctx, call);
  const { from } = historyWindow(args, snap);
  const ranked = rankGoldByDepth(snap.depths);
  const suggested = suggestedGold(snap.depths);
  let gold = suggested ?? ranked[0] ?? null;
  if (args.gold_mint) {
    const pick = ranked.find((d) => d.mint === args.gold_mint);
    if (!pick) throw new ToolError(`gold_mint ${args.gold_mint} is not a verified gold mint in this snapshot. Gold tokens are matched by mint address only; call data_status for the list.`);
    gold = pick;
  }
  const goldAsset: MarketAsset = gold ? goldProxy(gold.coinId) : 'pax-gold';
  const goldSymbol = gold ? (safeSymbol(gold.symbol) ?? REPLACED) : null;

  const options: Array<{ option: 'ngn-cash' | 'usd-coin' | 'gold' | 'solana'; asset: AssetKey; label: string; note: string | null }> = [
    { option: 'ngn-cash', asset: 'ngn-cash', label: 'Naira cash', note: 'Exact: the target split evenly. No market risk, no growth.' },
    { option: 'usd-coin', asset: 'usd-coin', label: 'USDC', note: null },
    {
      option: 'gold',
      asset: goldAsset,
      label: goldSymbol ? `Gold (${goldSymbol})` : 'Tokenized gold',
      note: gold ? `Backtested with ${goldAsset === 'tether-gold' ? 'XAUT' : 'PAXG'} NGN history as a price proxy.` : null,
    },
    { option: 'solana', asset: 'solana', label: 'SOL', note: null },
  ];
  const base = { months: args.months, billNgn: args.bill_ngn, escalation: args.escalation, targetCoverRate: args.target_cover_rate };
  let cashBaseline: { monthlyNgn: number; targetNgn: number } | null = null;
  const caveatSet = new Set<string>();
  const rows = options.map((o) => {
    const solve = solveScenario({ ...base, ...scenarioSeries(snap, o.asset, from), asset: o.asset });
    if (solve.kind === 'error') return { ...o, monthlyNgn: null, achievedCoverRate: null, windows: null, exact: false, atSolvedAmount: null, error: solve.message };
    if (solve.kind === 'cash') {
      cashBaseline = { monthlyNgn: solve.monthlyNgn, targetNgn: solve.targetNgn };
      return { ...o, monthlyNgn: solve.monthlyNgn, achievedCoverRate: 1, windows: null, exact: true, atSolvedAmount: null, error: null };
    }
    const run = runScenario({ ...base, ...scenarioSeries(snap, o.asset, from), asset: o.asset, monthlyNgn: solve.solve.monthlyNgn });
    const r = run.kind === 'market' ? run.result : null;
    for (const c of caveatsFor(r, from, ASSETS[o.asset].note, snap, ASSETS[o.asset].historyId)) caveatSet.add(c);
    return {
      ...o,
      monthlyNgn: solve.solve.monthlyNgn,
      achievedCoverRate: solve.solve.achievedCoverRate,
      windows: solve.solve.windows,
      exact: false,
      atSolvedAmount: r?.all
        ? {
            coverRate: r.all.coverRate,
            worstShortfallNgn: r.all.worstShortfallNgn,
            worstShortfallPct: r.all.worstShortfallPct,
            independentYears: r.all.independentYears,
            independentWindows: r.all.independentWindows,
            windowsStartingBeforeFloat: r.preFloat?.windows ?? 0,
          }
        : null,
      error: null,
    };
  });
  if (!cashBaseline) throw new ToolError('The cash baseline could not be computed.');
  const cb = cashBaseline as { monthlyNgn: number; targetNgn: number };
  if (gold?.issuerManaged && args.gold_mint) caveatSet.add(`The chosen gold token's USDC depth is issuer-managed: ${ISSUER_MANAGED[gold.coinId]}`);
  if (!suggested) caveatSet.add('No verified gold mint has non-issuer-managed USDC depth in this snapshot, so the engine suggests none.');
  caveatSet.add(limit(snap, 'No costs.'));
  const caveats = [...caveatSet];
  const structured = {
    ...envelope(ctx, fresh, caveats),
    inputs: { billNgn: args.bill_ngn, months: args.months, escalation: args.escalation, startFrom: from, singleSource: args.single_source, targetCoverRate: args.target_cover_rate },
    targetNgn: cb.targetNgn,
    cashBaseline: cb,
    rows,
    gold: { suggested: suggested ? goldRow(suggested) : null, used: gold ? goldRow(gold) : null, pricedBy: goldAsset, ranking: ranked.map(goldRow) },
  };
  const line = (r: (typeof rows)[number]) =>
    r.monthlyNgn === null
      ? `- ${r.label}: not solved. ${r.error}`
      : r.exact
        ? `- ${r.label}: ${ngn(r.monthlyNgn)}/mo (exact).`
        : `- ${r.label}: ${ngn(r.monthlyNgn)}/mo, covered ${pct(r.achievedCoverRate!)} of ${r.windows!.toLocaleString('en-US')} start dates${r.atSolvedAmount ? `; worst shortfall ${r.atSolvedAmount.worstShortfallNgn > 0 ? `${ngn(r.atSolvedAmount.worstShortfallNgn)} (${pct(r.atSolvedAmount.worstShortfallPct)})` : 'none'}; ${r.atSolvedAmount.independentWindows} non-overlapping windows` : ''}.`;
  const text = [
    `Monthly amount for ${pct(args.target_cover_rate)} cover of a ${ngn(args.bill_ngn)} bill over ${args.months} months${args.escalation ? `, rising ${pct(args.escalation)} a year (${ngn(cb.targetNgn)} on the due date)` : ''}, start dates from ${from ?? 'the start of the history (single-source included)'}:`,
    ...rows.map(line),
    suggested
      ? `Gold token suggested by USDC-side depth: ${safeSymbol(suggested.symbol) ?? REPLACED} (mint ${suggested.mint}), ${formatUsd(suggested.usdcDepthUsd)} of USDC-side depth.`
      : 'No gold token is suggested: none has non-issuer-managed USDC depth.',
    footer(fresh, caveats),
  ].join('\n');
  return { structured, text };
}
