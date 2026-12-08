/** data_status and explain_limits: what the snapshot holds, and the Method page's own words on what it can't show. */
import { z } from 'zod';
import { NAIRA_FLOAT_DATE, REGIME_NOTE } from '../../../src/engine';
import { HISTORY_COINS } from '../../../src/data/schemas';
import { continuousFrom } from '../../../src/data/loaders';
import { historyYears } from '../../../src/lib/derive';
import { formatNgn } from '../../../src/lib/format';
import { ASSETS, DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE } from '../../../src/lib/scenario';
import { REPLACED, safeId, safeSymbol } from '../sanitize';
import { SITE_URL, envelope, envelopeShape, footer, freshSnapshot, limit, methodFor, plain, type CallState, type ToolContext } from './common';

const SINGLE_SOURCE_NOTE = `NGN data before ${SINGLE_SOURCE_BEFORE} is single-source: it exists in only one CoinGecko endpoint and could not be cross-checked. Backtests start from ${DEFAULT_HISTORY_START} unless single_source is set.`;

export const dataStatusInput = {};

export const dataStatusOutput = {
  ...envelopeShape,
  usdNgnRate: z.number().describe('CoinGecko’s USD→NGN rate (NGN per $1) in this snapshot.'),
  history: z.array(
    z.object({
      coinId: z.string(),
      asset: z.string(),
      earliestDate: z.string(),
      continuousFrom: z.string(),
      latestDate: z.string(),
      dailyPoints: z.number(),
      years: z.number(),
      singleSourceBefore: z.string(),
    }),
  ),
  verifiedMints: z.array(
    z.object({
      role: z.enum(['gold', 'usdc', 'sol']),
      symbol: z.string(),
      coinId: z.string(),
      mint: z.string(),
      decimals: z.number().nullable(),
      geckoTerminalAgrees: z.boolean(),
    }),
  ),
  dataQuality: z.object({
    singleSourceBefore: z.string(),
    defaultHistoryStart: z.string(),
    nairaFloatDate: z.string(),
    regimeNote: z.string(),
    singleSourceNote: z.string(),
  }),
};

export async function dataStatus(_args: Record<string, never>, ctx: ToolContext, call: CallState) {
  const { snap, fresh } = await freshSnapshot(ctx, call);
  const history = HISTORY_COINS.map((id) => {
    const h = snap.history[id];
    return {
      coinId: id,
      asset: ASSETS[id].label,
      earliestDate: h.earliestDate,
      continuousFrom: continuousFrom(h),
      latestDate: h.latestDate,
      dailyPoints: h.pointCount,
      years: Math.floor(historyYears(h) * 10) / 10,
      singleSourceBefore: SINGLE_SOURCE_BEFORE,
    };
  });
  const verifiedMints = snap.mints.mints.map((m) => ({
    role: m.role,
    symbol: safeSymbol(m.symbol) ?? REPLACED,
    coinId: safeId(m.coinId) ?? REPLACED,
    mint: m.mint,
    decimals: m.decimals,
    geckoTerminalAgrees: m.onchainIdMatches,
  }));
  const caveats = [SINGLE_SOURCE_NOTE, REGIME_NOTE, limit(snap, 'One rate.'), limit(snap, 'Daily closes.')];
  if (verifiedMints.some((m) => !m.geckoTerminalAgrees)) caveats.push('At least one mint is not mapped back to its CoinGecko id by GeckoTerminal; treat it with care.');
  const structured = {
    ...envelope(ctx, fresh, caveats),
    usdNgnRate: snap.prices.ngnPerUsd,
    history,
    verifiedMints,
    dataQuality: { singleSourceBefore: SINGLE_SOURCE_BEFORE, defaultHistoryStart: DEFAULT_HISTORY_START, nairaFloatDate: NAIRA_FLOAT_DATE, regimeNote: REGIME_NOTE, singleSourceNote: SINGLE_SOURCE_NOTE },
  };
  const text = [
    `Snapshot generated ${fresh.generatedAt} (${fresh.ageHours.toFixed(1)} h ago; refused after ${fresh.maxAgeHours} h). CoinGecko USD→NGN: ${formatNgn(snap.prices.ngnPerUsd, { decimals: 2 })} per $1.`,
    'NGN daily history:',
    ...history.map((h) => `- ${h.asset} (${h.coinId}): ${h.earliestDate} to ${h.latestDate}, ${h.dailyPoints.toLocaleString('en-US')} closes, ${h.years.toFixed(1)} years.`),
    'Verified Solana mints (matched by address, never by symbol):',
    ...verifiedMints.map((m) => `- ${m.role} ${m.symbol} (${m.coinId}): ${m.mint}${m.geckoTerminalAgrees ? '' : ' (GeckoTerminal does not agree)'}`),
    footer(fresh, caveats),
  ].join('\n');
  return { structured, text };
}

// ---------- explain_limits ----------

const TOPICS = ['all', 'backtest', 'plan', 'exit', 'funding', 'limits'] as const;
const TOPIC_ID = { backtest: 'how', plan: 'plan', exit: 'exit', funding: 'funding', limits: 'limits' } as const;

export const explainLimitsInput = {
  topic: z
    .enum(TOPICS)
    .default('all')
    .describe('Which part of the method: backtest, plan, exit, funding (and what the memo proves), limits, or all (default).'),
};

export const explainLimitsOutput = {
  ...envelopeShape,
  methodPage: z.string(),
  sections: z.array(
    z.object({
      id: z.enum(['how', 'plan', 'exit', 'funding', 'limits']),
      title: z.string(),
      paragraphs: z.array(z.string()).describe('Plain text, in order; list items are prefixed "- " or "1. ".'),
    }),
  ),
};

export async function explainLimits(args: z.infer<z.ZodObject<typeof explainLimitsInput>>, ctx: ToolContext, call: CallState) {
  const { snap, fresh } = await freshSnapshot(ctx, call);
  const all = methodFor(snap);
  const chosen = args.topic === 'all' ? all : all.filter((s) => s.id === TOPIC_ID[args.topic as Exclude<(typeof TOPICS)[number], 'all'>]);
  const sections = chosen.map((s) => ({
    id: s.id,
    title: s.title,
    paragraphs: s.blocks.flatMap((b) => (b.kind === 'p' ? b.items.map(plain) : b.items.map((it, i) => `${b.kind === 'ol' ? `${i + 1}.` : '-'} ${plain(it)}`))),
  }));
  const caveats: string[] = [];
  const structured = { ...envelope(ctx, fresh, caveats), methodPage: `${SITE_URL}#/method`, sections };
  const text = [
    `From IléPot's Method page (${SITE_URL}#/method), the same text:`,
    ...sections.flatMap((s) => ['', `## ${s.title}`, ...s.paragraphs]),
    footer(fresh, caveats),
  ].join('\n');
  return { structured, text };
}
