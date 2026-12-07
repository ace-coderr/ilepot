import type { CoinGeckoClient } from './coingecko';
import { onchainIncludedTokenSchema, onchainPoolsSchema, type OnchainPool } from './cg-schemas';
import type { Pool } from '../../src/data/schemas';

/** GeckoTerminal dex ids on Solana known to be concentrated-liquidity / bin AMMs. */
const CONCENTRATED = /(clmm|dlmm|whirlpool|^orca$|^meteora$|concentrated|invariant|crema|byreal)/i;
/** Known constant-product (full-range) AMMs. */
const CONSTANT_PRODUCT = /^(raydium|raydium-cp|pumpswap|pump-fun|meteora-damm(-v\d)?|fluxbeam|saros-amm|lifinity-v\d?)$/i;

export function classifyDex(dexId: string): boolean | 'unknown' {
  if (CONCENTRATED.test(dexId)) return true;
  if (CONSTANT_PRODUCT.test(dexId)) return false;
  return 'unknown';
}

const num = (v: string | number | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const addressFromId = (id: string | undefined): string => (id ?? '').replace(/^solana_/, '');

/**
 * Turns a composition-bearing pool into the snapshot shape, deciding which
 * side a seller of `mint` is paid from and whether that side is USDC.
 */
export function toPool(p: OnchainPool, mint: string, usdcMint: string, symbols: Map<string, string | null>): Pool {
  const a = p.attributes;
  const baseAddr = addressFromId(p.relationships.base_token.data?.id);
  const quoteAddr = addressFromId(p.relationships.quote_token.data?.id);
  const counterSide = baseAddr === mint ? 'quote' : 'base';
  const counterAddr = counterSide === 'quote' ? quoteAddr : baseAddr;
  const counterIsUsdc = counterAddr === usdcMint && mint !== usdcMint;
  const quoteLiq = num(a.quote_token_liquidity_usd);
  const baseLiq = num(a.base_token_liquidity_usd);
  const counterLiq = counterSide === 'quote' ? quoteLiq : baseLiq;
  const dexId = p.relationships.dex?.data?.id ?? 'unknown';
  return {
    address: a.address,
    name: a.name,
    dexId,
    concentrated: classifyDex(dexId),
    reserveUsd: num(a.reserve_in_usd) ?? 0,
    base: {
      address: baseAddr,
      symbol: symbols.get(baseAddr) ?? null,
      balance: num(a.base_token_balance),
      liquidityUsd: baseLiq,
    },
    quote: {
      address: quoteAddr,
      symbol: symbols.get(quoteAddr) ?? null,
      balance: num(a.quote_token_balance),
      liquidityUsd: quoteLiq,
    },
    counterSide,
    counterIsUsdc,
    usdcCounterUsd: counterIsUsdc ? (counterLiq ?? 0) : 0,
  };
}

function symbolsFrom(included: unknown[] | undefined): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const item of included ?? []) {
    const t = onchainIncludedTokenSchema.safeParse(item);
    if (t.success) m.set(t.data.attributes.address, t.data.attributes.symbol);
  }
  return m;
}

export interface TokenPoolsResult {
  pools: Pool[];
  headlineReserveUsd: number;
  usdcSellDepthUsd: number;
  calls: number;
  /** Pools listed but missing composition fields (counted with null balances). */
  missingComposition: number;
}

/**
 * Pools for a Solana mint with per-side composition:
 *  1. /onchain/networks/solana/tokens/{mint}/pools lists the top pools (base, quote, dex),
 *  2. /onchain/networks/solana/pools/multi/{addresses}?include_composition=true
 *     adds base/quote balances and per-side USD liquidity.
 * Sell depth into USDC = sum of the USDC-side liquidity across pools whose
 * counter token is the CoinGecko-verified USDC mint.
 */
export async function fetchTokenPools(
  client: CoinGeckoClient,
  mint: string,
  usdcMint: string,
  maxPools = 20,
): Promise<TokenPoolsResult> {
  const before = client.requestCount;
  const listed = await client.get(
    `/onchain/networks/solana/tokens/${mint}/pools`,
    { include: 'base_token,quote_token,dex', page: 1 },
    onchainPoolsSchema,
  );
  const top = listed.data.slice(0, Math.min(maxPools, 30));
  const symbols = symbolsFrom(listed.included);
  let composed: OnchainPool[] = [];
  if (top.length > 0) {
    const multi = await client.get(
      `/onchain/networks/solana/pools/multi/${top.map((p) => p.attributes.address).join(',')}`,
      { include: 'base_token,quote_token,dex', include_composition: true },
      onchainPoolsSchema,
    );
    symbolsFrom(multi.included).forEach((v, k) => symbols.set(k, v));
    composed = multi.data;
  }
  const byAddr = new Map(composed.map((p) => [p.attributes.address, p]));
  let missingComposition = 0;
  const pools = top.map((p) => {
    const withComp = byAddr.get(p.attributes.address);
    if (!withComp || withComp.attributes.quote_token_liquidity_usd == null) missingComposition++;
    return toPool(withComp ?? p, mint, usdcMint, symbols);
  });
  pools.sort((x, y) => y.usdcCounterUsd - x.usdcCounterUsd || y.reserveUsd - x.reserveUsd);
  return {
    pools,
    headlineReserveUsd: pools.reduce((s, p) => s + p.reserveUsd, 0),
    usdcSellDepthUsd: pools.reduce((s, p) => s + p.usdcCounterUsd, 0),
    calls: client.requestCount - before,
    missingComposition,
  };
}
