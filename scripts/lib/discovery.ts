import type { CoinGeckoClient } from './coingecko';
import {
  categoriesListSchema,
  coinDetailSchema,
  coinsListWithPlatformsSchema,
  coinsMarketsSchema,
  onchainTokenSchema,
} from './cg-schemas';
import type { VerifiedMint } from '../../src/data/schemas';

export const GOLD_CATEGORY_ID = 'tokenized-gold';
/** Gold instruments the planner names explicitly; always checked even if the category changes. */
export const REQUIRED_GOLD_IDS = ['pax-gold', 'tether-gold', 'tether-gold-tokens'] as const;
/** CoinGecko ids whose Solana platform address gives the USDC and wrapped-SOL mints. */
export const USDC_COIN_ID = 'usd-coin';
export const WSOL_COIN_ID = 'wrapped-solana';
export const SOLANA_PLATFORM = 'solana';

export interface GoldCandidate {
  coinId: string;
  symbol: string;
  name: string;
  solanaMint: string | null;
}

export interface DiscoveryResult {
  goldCategoryFound: boolean;
  goldCoinsChecked: number;
  goldCandidates: GoldCandidate[];
  mints: VerifiedMint[];
  calls: number;
}

/**
 * Finds Solana mints ONLY from CoinGecko's own coin platform data:
 *  1. coins in the tokenized-gold category (+ the required gold ids),
 *  2. their `platforms.solana` address from /coins/list?include_platform=true,
 *  3. decimals from /coins/{id} detail_platforms,
 *  4. a cross-check that GeckoTerminal maps the mint back to the same coin id.
 * Many fake tokens reuse PAXG/XAUT symbols on Solana; symbols are never used to pick a mint.
 */
export async function discoverMints(client: CoinGeckoClient): Promise<DiscoveryResult> {
  const before = client.requestCount;
  const categories = await client.get('/coins/categories/list', {}, categoriesListSchema);
  const goldCategoryFound = categories.some((c) => c.category_id === GOLD_CATEGORY_ID);

  const goldIds = new Set<string>(REQUIRED_GOLD_IDS);
  if (goldCategoryFound) {
    for (let page = 1; page <= 4; page++) {
      const rows = await client.get(
        '/coins/markets',
        { vs_currency: 'usd', category: GOLD_CATEGORY_ID, per_page: 250, page },
        coinsMarketsSchema,
      );
      rows.forEach((r) => goldIds.add(r.id));
      if (rows.length < 250) break;
    }
  }

  const all = await client.get('/coins/list', { include_platform: true }, coinsListWithPlatformsSchema);
  const byId = new Map(all.map((c) => [c.id, c]));

  const goldCandidates: GoldCandidate[] = [...goldIds].sort().map((id) => {
    const c = byId.get(id);
    const mint = c?.platforms?.[SOLANA_PLATFORM]?.trim() || null;
    return { coinId: id, symbol: c?.symbol ?? '?', name: c?.name ?? '(not in /coins/list)', solanaMint: mint };
  });

  const wanted: Array<{ coinId: string; role: VerifiedMint['role'] }> = [
    ...goldCandidates.filter((g) => g.solanaMint).map((g) => ({ coinId: g.coinId, role: 'gold' as const })),
    { coinId: USDC_COIN_ID, role: 'usdc' },
    { coinId: WSOL_COIN_ID, role: 'sol' },
  ];

  const mints: VerifiedMint[] = [];
  for (const { coinId, role } of wanted) {
    const detail = await client.get(
      `/coins/${encodeURIComponent(coinId)}`,
      {
        localization: false,
        tickers: false,
        market_data: false,
        community_data: false,
        developer_data: false,
        sparkline: false,
      },
      coinDetailSchema,
    );
    const mint = detail.platforms?.[SOLANA_PLATFORM]?.trim();
    if (!mint) {
      if (role === 'gold') continue; // listed in /coins/list but not in detail: skip, reported via candidates
      throw new Error(`CoinGecko lists no Solana platform address for ${coinId}`);
    }
    const decimals = detail.detail_platforms?.[SOLANA_PLATFORM]?.decimal_place ?? null;
    const onchain = await client.get(`/onchain/networks/solana/tokens/${mint}`, {}, onchainTokenSchema);
    mints.push({
      coinId,
      symbol: detail.symbol.toUpperCase(),
      name: detail.name,
      mint,
      decimals,
      role,
      onchainIdMatches: onchain.data.attributes.coingecko_coin_id === coinId,
    });
  }

  return {
    goldCategoryFound,
    goldCoinsChecked: goldIds.size,
    goldCandidates,
    mints,
    calls: client.requestCount - before,
  };
}
