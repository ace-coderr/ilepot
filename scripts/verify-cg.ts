/**
 * npm run verify:cg
 *
 * Checks every CoinGecko capability IléPot depends on and writes the findings
 * to docs/verification.md. The API key is never written or printed.
 */
import { join } from 'node:path';
import { CoinGeckoClient } from './lib/coingecko';
import { requireApiKey } from './lib/env';
import { onchainPoolsSchema, onchainTokenSchema, pingSchema, supportedVsSchema } from './lib/cg-schemas';
import { fetchNgnHistory, HISTORY_FROM_SEC } from './lib/history';
import { discoverMints, GOLD_CATEGORY_ID } from './lib/discovery';
import { fetchTokenPools } from './lib/pools';
import { writeAllOrNothing } from './lib/files';
import { HISTORY_COINS } from '../src/data/schemas';
import { z } from 'zod';

const fmtUsd = (n: number | null) =>
  n === null ? 'n/a' : `$${n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0 })}`;
const fmtNum = (n: number | null) => (n === null ? 'n/a' : n.toLocaleString('en-US', { maximumFractionDigits: 4 }));
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

async function main(): Promise<void> {
  const apiKey = requireApiKey();
  const client = new CoinGeckoClient({ apiKey, log: (m) => console.log(m) });
  const now = new Date();
  const toSec = Math.floor(now.getTime() / 1000);
  const md: string[] = [];
  const push = (...lines: string[]) => md.push(...lines);

  push(
    '# CoinGecko API verification',
    '',
    `Generated ${now.toISOString()} by \`npm run verify:cg\` against \`https://pro-api.coingecko.com/api/v3\`.`,
    'The API key is read from `COINGECKO_API_KEY` and never written here.',
    '',
    '[Data provided by CoinGecko](https://www.coingecko.com/en/api)',
    '',
  );

  // a. ping + NGN support
  const ping = await client.get('/ping', {}, pingSchema);
  const vs = await client.get('/simple/supported_vs_currencies', {}, supportedVsSchema);
  const hasNgn = vs.includes('ngn');
  push(
    '## a. Reachability and NGN support',
    '',
    `- \`/ping\`: OK (“${ping.gecko_says}”)`,
    `- \`/simple/supported_vs_currencies\` includes \`ngn\`: **${hasNgn ? 'yes' : 'NO'}** (${vs.length} currencies)`,
    '',
  );
  if (!hasNgn) throw new Error('ngn is not a supported vs_currency');

  // b. NGN history availability, single call vs chunked
  push(
    '## b. NGN daily history (`/coins/{id}/market_chart/range`, `vs_currency=ngn`, `interval=daily`)',
    '',
    `Requested from ${isoDay(HISTORY_FROM_SEC * 1000)} to ${isoDay(now.getTime())}. “Single call” requests the whole range at once;`,
    '“chunked” requests consecutive 365-day ranges and merges them. If both agree, one call is enough.',
    '',
    '| Coin id | Single call: earliest | Single call: daily points | Single call: gaps > 3 days | Chunked: earliest | Chunked: daily points (calls) | Chunked: gaps > 3 days | Latest |',
    '|---|---|---|---|---|---|---|---|',
  );
  const gaps = (pts: ReadonlyArray<readonly [string, number]>) => {
    const out: string[] = [];
    for (let i = 1; i < pts.length; i++) {
      const d = (Date.parse(pts[i]![0]) - Date.parse(pts[i - 1]![0])) / 86_400_000;
      if (d > 3) out.push(`${pts[i - 1]![0]} → ${pts[i]![0]}`);
    }
    return out;
  };
  let singleCovers = true;
  const gapNotes: string[] = [];
  for (const id of HISTORY_COINS) {
    const single = await fetchNgnHistory(client, id, { toSec, chunkDays: null });
    const chunked = await fetchNgnHistory(client, id, { toSec, chunkDays: 365 });
    const sg = gaps(single.points);
    const cg = gaps(chunked.points);
    const singleDates = new Set(single.points.map((p) => p[0]));
    const covers = chunked.points.every((p) => singleDates.has(p[0])) && sg.length === 0;
    if (!covers) singleCovers = false;
    if (sg.length) gapNotes.push(`- \`${id}\` single call gaps: ${sg.join(', ')}`);
    if (cg.length) gapNotes.push(`- \`${id}\` chunked gaps: ${cg.join(', ')}`);
    push(
      `| \`${id}\` | ${single.points[0]?.[0] ?? 'none'} | ${single.points.length} | ${sg.length} | ${chunked.points[0]?.[0] ?? 'none'} | ${chunked.points.length} (${chunked.calls}) | ${cg.length} | ${single.points.at(-1)?.[0] ?? 'none'} |`,
    );
  }
  push('', ...gapNotes, '');
  push(
    singleCovers
      ? '**Finding:** one call returns the full, gap-free daily range for every asset and includes every day the chunked fetch returns. Chunking is not needed; the snapshot uses one call per asset (`HISTORY_CHUNK_DAYS = null`).'
      : '**Finding:** the single call is missing days or has gaps for at least one asset; review before changing `HISTORY_CHUNK_DAYS`.',
    '',
  );

  // c. Gold mints on Solana from CoinGecko platform data
  const disc = await discoverMints(client);
  push(
    '## c. Solana mints from CoinGecko platform data',
    '',
    `Gold candidates: every coin in CoinGecko category \`${GOLD_CATEGORY_ID}\` (found: ${disc.goldCategoryFound ? 'yes' : 'NO'}) plus \`pax-gold\`, \`tether-gold\`, \`tether-gold-tokens\`.`,
    'Each coin’s Solana address is taken from `platforms.solana` (`/coins/list?include_platform=true`, confirmed by `/coins/{id}`). Symbols are never used:',
    'many unrelated Solana tokens reuse the PAXG / XAUT symbols. “GeckoTerminal agrees” means',
    '`/onchain/networks/solana/tokens/{mint}` reports the same `coingecko_coin_id`.',
    '',
    `Gold coins checked: ${disc.goldCoinsChecked}. With a Solana address:`,
    '',
    '| CoinGecko id | Symbol | Name | Solana mint | Decimals | GeckoTerminal agrees |',
    '|---|---|---|---|---|---|',
    ...disc.mints.map(
      (m) =>
        `| \`${m.coinId}\` | ${m.symbol} | ${m.name} | \`${m.mint}\` | ${m.decimals ?? 'n/a'} | ${m.onchainIdMatches ? 'yes' : '**no**'} |`,
    ),
    '',
    `Gold coins in the category with **no** Solana address on CoinGecko: ${
      disc.goldCandidates
        .filter((g) => !g.solanaMint)
        .map((g) => `\`${g.coinId}\``)
        .join(', ') || 'none'
    }.`,
    '',
  );

  // Fake-symbol evidence: pools whose base token claims a gold symbol but is not a verified mint.
  const verifiedGold = new Set(disc.mints.filter((m) => m.role === 'gold').map((m) => m.mint));
  const searchTokenSchema = z.object({
    data: z.array(z.object({ relationships: z.object({ base_token: z.object({ data: z.object({ id: z.string() }) }) }) })),
    included: z.array(z.unknown()).optional(),
  });
  push('Same-symbol tokens on Solana (GeckoTerminal pool search), showing why mints must come from CoinGecko ids:', '');
  for (const sym of ['PAXG', 'XAUT', 'XAUt0']) {
    const r = await client.get('/onchain/search/pools', { query: sym, network: 'solana' }, searchTokenSchema);
    const baseMints = new Set(r.data.map((p) => p.relationships.base_token.data.id.replace(/^solana_/, '')));
    const fakes = [...baseMints].filter((m) => !verifiedGold.has(m));
    push(`- “${sym}”: ${r.data.length} pools, ${baseMints.size} distinct base mints, ${fakes.length} not CoinGecko-verified gold mints.`);
  }
  push('');

  // d. Pool depth, quote side
  const usdc = disc.mints.find((m) => m.role === 'usdc');
  if (!usdc) throw new Error('USDC mint not found');
  push(
    '## d. Pool depth on Solana (quote side)',
    '',
    'Requested as specified: `/onchain/networks/solana/tokens/{mint}/pools?include=top_pools&include_composition=true`,',
    'and `/onchain/networks/solana/tokens/{mint}?include=top_pools&include_composition=true`.',
    '',
  );
  for (const m of disc.mints.filter((x) => x.role !== 'usdc').concat(usdc)) {
    const asSpecified = await client.get(
      `/onchain/networks/solana/tokens/${m.mint}/pools`,
      { include: 'top_pools', include_composition: true },
      onchainPoolsSchema,
    );
    const specHasComp = asSpecified.data.some((p) => p.attributes.quote_token_liquidity_usd != null);
    const tokenTop = await client.get(
      `/onchain/networks/solana/tokens/${m.mint}`,
      { include: 'top_pools', include_composition: true },
      onchainTokenSchema,
    );
    const topIncluded = (tokenTop.included ?? []).filter(
      (x): x is { type: string; attributes: Record<string, unknown> } =>
        typeof x === 'object' && x !== null && (x as { type?: string }).type === 'pool',
    );
    const topHasComp = topIncluded.some((p) => p.attributes.quote_token_liquidity_usd != null);
    const r = await fetchTokenPools(client, m.mint, usdc.mint);
    push(
      `### ${m.symbol} (\`${m.coinId}\`, mint \`${m.mint}\`)`,
      '',
      `- \`/tokens/{mint}/pools\` with \`include=top_pools&include_composition=true\`: ${asSpecified.data.length} pools, composition fields present: **${specHasComp ? 'yes' : 'no'}**.`,
      `- \`/tokens/{mint}?include=top_pools&include_composition=true\`: ${topIncluded.length} top pools included, composition present: **${topHasComp ? 'yes' : 'no'}**.`,
      `- Used by the snapshot: pool list from \`/tokens/{mint}/pools\` + composition from \`/pools/multi/{addresses}?include_composition=true\` (${r.pools.length} pools, ${r.missingComposition} without composition).`,
      `- Headline \`reserve_in_usd\` total: **${fmtUsd(r.headlineReserveUsd)}**. USDC-side sell depth: **${fmtUsd(r.usdcSellDepthUsd)}**.`,
      '',
      '| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |',
      '|---|---|---|---|---|---|---|---|',
      ...r.pools.slice(0, 10).map((p) => {
        const c = p.counterSide === 'quote' ? p.quote : p.base;
        return `| ${p.name} | ${p.dexId} | ${p.concentrated} | ${fmtUsd(p.reserveUsd)} | ${c.symbol ?? c.address.slice(0, 6)} | ${fmtNum(c.balance)} | ${fmtUsd(c.liquidityUsd)} | ${p.counterIsUsdc ? fmtUsd(p.usdcCounterUsd) : 'no'} |`;
      }),
      r.pools.length > 10 ? `\n(${r.pools.length - 10} more pools in data/live/pools.json)` : '',
      '',
    );
  }

  // e. Jupiter keyless quote from Node
  const wsol = disc.mints.find((m) => m.role === 'sol');
  push('## e. Keyless Jupiter quote from Node', '');
  const jupResults: string[] = [];
  let jupReachable = false;
  for (const base of ['https://lite-api.jup.ag/swap/v1/quote', 'https://api.jup.ag/swap/v1/quote']) {
    const url = `${base}?inputMint=${wsol!.mint}&outputMint=${usdc.mint}&amount=1000000000&slippageBps=50`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      const body = (await res.json().catch(() => null)) as { outAmount?: string; priceImpactPct?: string } | null;
      const ok = res.ok && typeof body?.outAmount === 'string';
      if (ok) jupReachable = true;
      jupResults.push(
        `- \`${base}\` (no key): HTTP ${res.status}${ok ? `, quote returned (1 SOL → ${(Number(body!.outAmount) / 1e6).toFixed(2)} USDC, priceImpactPct ${body!.priceImpactPct})` : ', no quote'}`,
      );
    } catch (e) {
      jupResults.push(`- \`${base}\`: unreachable (${(e as Error).name})`);
    }
  }
  push(
    ...jupResults,
    '',
    `**Keyless Jupiter quote reachable from Node: ${jupReachable ? 'YES' : 'NO'}.**`,
    jupReachable
      ? 'Sell depth in the engine still uses CoinGecko pool reserves (labelled as an estimate). A live Jupiter quote can be added later as a cross-check; it is not wired in yet.'
      : 'Sell depth uses pool-reserve estimates only, labelled as such.',
    '',
    `_${client.requestCount} CoinGecko requests._`,
    '',
  );

  const out = md.join('\n');
  writeAllOrNothing([{ path: join(process.cwd(), 'docs', 'verification.md'), content: out }], apiKey);
  console.log(`verification written to docs/verification.md (${client.requestCount} requests)`);
}

main().catch((e) => {
  const key = process.env.COINGECKO_API_KEY;
  const msg = e instanceof Error ? e.message : String(e);
  console.error(`verify:cg FAILED: ${key ? msg.split(key).join('[REDACTED]') : msg}`);
  process.exitCode = 1;
});
