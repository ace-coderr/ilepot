/**
 * exit_check: the Exit page's depth figures and slippage estimate for one
 * verified mint, and optionally a live keyless Jupiter quote (labelled with its
 * source; the estimate stays the fallback). Tokens are matched by mint.
 */
import { z } from 'zod';
import { EXIT_DEPTH_LABEL, estimateExitDepth } from '../../../src/engine';
import { ISSUER_MANAGED, quoteSidePools, type MintDepth } from '../../../src/lib/derive';
import { displaySymbol } from '../../../src/lib/depth-display';
import { formatPct, formatUsd } from '../../../src/lib/format';
import { formatUnits, isAddress } from '../../../src/lib/solana-core';
import { JUPITER_QUOTE_URL, jupiterQuote, sellAmountBaseUnits } from '../../../src/solana/jupiter';
import { REPLACED, safeId, safeLabel, safeSymbol } from '../sanitize';
import type { Snapshot } from '../snapshot';
import { ToolError, envelope, envelopeShape, footer, freshSnapshot, limit, type CallState, type ToolContext } from './common';

/** The Exit page's sell-size limit. */
export const MAX_SELL_USD = 1e9;
export const QUOTE_TIMEOUT_MS = 10_000;
const QUOTE_SOURCE = `Jupiter lite API (keyless), ${JUPITER_QUOTE_URL}`;

export const exitCheckInput = {
  token: z
    .string()
    .trim()
    .min(1)
    .max(44)
    .describe(
      'The token to sell: its Solana mint address (preferred), or the symbol of a verified mint in the snapshot (e.g. PAXG, XAUt0, VNXAU, SOL). A symbol is only a lookup into the verified list; results are always keyed by mint.',
    ),
  sell_usd: z.number().positive().max(MAX_SELL_USD).describe('Sell size in US dollars, above 0 and at most $1 billion (the Exit page limit).'),
  live_quote: z
    .boolean()
    .default(false)
    .describe('Also ask Jupiter’s keyless quote API for a live route into USDC. If it fails, the result says so and the pool-reserve estimate stands.'),
};

const tokenSchema = z.object({
  coinId: z.string(),
  symbol: z.string(),
  mint: z.string(),
  role: z.enum(['gold', 'sol']),
  matchedBy: z.enum(['mint', 'symbol']),
});

export const exitCheckOutput = {
  ...envelopeShape,
  token: tokenSchema,
  sellUsd: z.number(),
  depth: z.object({
    usdcDepthUsd: z.number().describe('USDC-side reserves summed over the pools paired with USDC: all a seller can be paid from.'),
    usdcPools: z.number(),
    poolsInSnapshot: z.number(),
    topPoolShare: z.number().describe('Share of USDC-side depth in the single largest pool (0..1).'),
    concentratedLiquidity: z.union([z.boolean(), z.literal('unknown')]).describe('Any USDC pool is CLMM/DLMM (true) or of unknown type.'),
    issuerManaged: z.boolean(),
    issuerNote: z.string().nullable(),
    headlineReserveUsd: z.number().describe('Both sides of every pool; not sell depth.'),
  }),
  usdcPools: z.array(z.object({ address: z.string(), dex: z.string(), usdcSideUsd: z.number(), concentrated: z.union([z.boolean(), z.literal('unknown')]) })),
  estimate: z.object({
    isEstimate: z.literal(true),
    label: z.string(),
    method: z.string(),
    priceImpact: z.number().describe('Estimated slippage as a fraction (0.012 = 1.2%). An estimate, not a quote.'),
    expectedOutUsd: z.number(),
    quoteSideUsd: z.number(),
    poolsUsed: z.number(),
    noDepth: z.boolean(),
    includesConcentrated: z.boolean(),
    caveats: z.array(z.string()),
  }),
  liveQuote: z.object({
    status: z.enum(['not requested', 'ok', 'failed']),
    source: z.string(),
    inAmountBaseUnits: z.string().nullable(),
    outUsdc: z.string().nullable().describe('USDC out, exact decimal.'),
    priceImpact: z.number().nullable().describe('Jupiter’s reported price impact as a fraction.'),
    routeLabels: z.array(z.string()),
    error: z.string().nullable(),
    note: z.string(),
  }),
};

/** Finds the token among the verified mints: by mint, or by an exact (case-insensitive) symbol of a verified mint. */
function findToken(snap: Snapshot, token: string): { d: MintDepth; by: 'mint' | 'symbol' } {
  const verified = new Set(snap.mints.mints.map((m) => m.mint));
  const candidates = snap.depths.filter((d) => verified.has(d.mint));
  if (isAddress(token)) {
    const d = candidates.find((x) => x.mint === token);
    if (!d) throw new ToolError(`Mint ${token} is not one of the verified mints in this snapshot. Only mints taken from CoinGecko platform data and cross-checked on-chain are checked; call data_status for the list.`);
    return { d, by: 'mint' };
  }
  const sym = safeSymbol(token);
  if (!sym) throw new ToolError('token must be a Solana mint address or a plain symbol (letters, digits and . + _ - only, up to 12 characters).');
  const want = sym.toUpperCase();
  const hits = candidates.filter((d) => [safeSymbol(d.symbol), safeSymbol(displaySymbol(d))].some((s) => s?.toUpperCase() === want));
  if (hits.length === 0) {
    throw new ToolError(`No verified mint in this snapshot has the symbol ${sym}. Many unrelated Solana tokens reuse gold symbols, so a symbol is only matched against the verified list; pass the mint address, or call data_status for the verified mints.`);
  }
  if (hits.length > 1) throw new ToolError(`The symbol ${sym} matches ${hits.length} verified mints (${hits.map((h) => h.mint).join(', ')}). Pass the mint address.`);
  return { d: hits[0]!, by: 'symbol' };
}

export async function exitCheck(args: z.infer<z.ZodObject<typeof exitCheckInput>>, ctx: ToolContext, call: CallState) {
  const { snap, fresh } = await freshSnapshot(ctx, call);
  const { d, by } = findToken(snap, args.token);
  if (d.role === 'usdc') throw new ToolError('USDC is the currency an exit is sold into, so it has no exit check. Pass a gold token or SOL.');
  const symbol = d.role === 'sol' ? 'SOL' : (safeSymbol(displaySymbol(d)) ?? REPLACED);
  const est = estimateExitDepth(args.sell_usd, quoteSidePools(d));
  const issuer = ISSUER_MANAGED[d.coinId] ?? null;

  let liveQuote: z.infer<typeof exitCheckOutput.liveQuote> = {
    status: 'not requested',
    source: QUOTE_SOURCE,
    inAmountBaseUnits: null,
    outUsdc: null,
    priceImpact: null,
    routeLabels: [],
    error: null,
    note: 'Not requested. The pool-reserve estimate above is the figure.',
  };
  if (args.live_quote) {
    const usdcMint = snap.mints.mints.find((m) => m.role === 'usdc')?.mint ?? null;
    const m = snap.mints.mints.find((x) => x.mint === d.mint);
    const usd = snap.prices.prices[d.coinId]?.usd;
    const fail = (error: string) => ({ ...liveQuote, status: 'failed' as const, error, note: 'The live quote failed, so the pool-reserve estimate above stands. It is an estimate, not a quote.' });
    if (!usdcMint || !m || m.decimals === null || !usd) liveQuote = fail('no price or decimals in the snapshot');
    else {
      const amount = sellAmountBaseUnits(args.sell_usd, usd, m.decimals);
      if (amount <= 0n) liveQuote = fail('the sell size is less than one base unit of the token');
      else {
        try {
          const q = await jupiterQuote(d.mint, usdcMint, amount, AbortSignal.timeout(QUOTE_TIMEOUT_MS), ctx.fetch);
          liveQuote = {
            status: 'ok',
            source: QUOTE_SOURCE,
            inAmountBaseUnits: q.inAmount.toString(),
            outUsdc: formatUnits(q.outAmount, 6),
            priceImpact: Number.isFinite(q.priceImpact) ? q.priceImpact : null,
            routeLabels: q.routeLabels.slice(0, 8).map((l) => safeLabel(l) ?? REPLACED),
            error: null,
            note: `A live route quote from Jupiter at ${new Date(ctx.now()).toISOString()}, for ${amount} base units (the sell size at the snapshot’s USD price). Quotes move by the second; nothing was signed or sent.`,
          };
        } catch (e) {
          liveQuote = fail(String((e as Error).message).slice(0, 160));
        }
      }
    }
  }

  const caveats = [...est.caveats, limit(snap, 'Depth is a snapshot.')];
  if (issuer) caveats.push(issuer, limit(snap, 'Issuer relationships are inferred.'));
  if (d.usdcPools > 0 && d.topPoolShare > 0.9) caveats.push(`${formatPct(d.topPoolShare, 1)} of the USDC-side depth sits in one pool.`);
  const structured = {
    ...envelope(ctx, fresh, caveats),
    token: { coinId: safeId(d.coinId) ?? REPLACED, symbol, mint: d.mint, role: d.role, matchedBy: by },
    sellUsd: args.sell_usd,
    depth: {
      usdcDepthUsd: d.usdcDepthUsd,
      usdcPools: d.usdcPools,
      poolsInSnapshot: d.pools.length,
      topPoolShare: d.topPoolShare,
      concentratedLiquidity: d.concentrated,
      issuerManaged: !!issuer,
      issuerNote: issuer,
      headlineReserveUsd: d.headlineUsd,
    },
    usdcPools: quoteSidePools(d).map((p) => ({
      address: isAddress(p.poolAddress) ? p.poolAddress : REPLACED,
      dex: safeLabel(p.dexId) ?? REPLACED,
      usdcSideUsd: p.quoteSideUsd,
      concentrated: p.concentrated,
    })),
    estimate: {
      isEstimate: true as const,
      label: EXIT_DEPTH_LABEL,
      method: est.method,
      priceImpact: est.priceImpact,
      expectedOutUsd: est.expectedOutUsd,
      quoteSideUsd: est.quoteSideUsd,
      poolsUsed: est.poolsUsed,
      noDepth: est.noDepth,
      includesConcentrated: est.includesConcentrated,
      caveats: est.caveats,
    },
    liveQuote,
  };
  const text = [
    `Exit check: selling ${formatUsd(args.sell_usd)} of ${symbol} (mint ${d.mint}, matched by ${by}) into USDC on Solana.`,
    `- USDC-side depth: ${formatUsd(d.usdcDepthUsd)} across ${d.usdcPools} USDC pool${d.usdcPools === 1 ? '' : 's'} (of ${d.pools.length} in the snapshot); largest pool holds ${d.usdcPools ? formatPct(d.topPoolShare, 1) : 'n/a'}.`,
    `- Concentrated liquidity (CLMM): ${d.concentrated === true ? 'yes' : d.concentrated === 'unknown' ? 'unknown' : d.usdcPools ? 'no' : 'n/a'}. Issuer-managed: ${issuer ? 'yes' : 'no'}.`,
    est.noDepth
      ? '- Estimated slippage: cannot sell. There is no USDC-side depth in the snapshot pools.'
      : `- Estimated slippage (an estimate, not a quote): ${formatPct(est.priceImpact, 2)}, about ${formatUsd(est.expectedOutUsd)} out.`,
    liveQuote.status === 'ok'
      ? `- Live quote (${QUOTE_SOURCE}): ${liveQuote.outUsdc} USDC out, reported price impact ${liveQuote.priceImpact === null ? 'n/a' : formatPct(liveQuote.priceImpact, 2)}, route ${liveQuote.routeLabels.join(' → ') || 'n/a'}.`
      : liveQuote.status === 'failed'
        ? `- Live quote failed (${liveQuote.error}); the estimate above stands.`
        : '- Live quote: not requested.',
    `Method: ${EXIT_DEPTH_LABEL}`,
    footer(fresh, caveats),
  ].join('\n');
  return { structured, text };
}
