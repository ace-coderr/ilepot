import { z } from 'zod';

/** Schemas for the CoinGecko / GeckoTerminal (onchain) responses the scripts consume. */

export const pingSchema = z.object({ gecko_says: z.string() });
export const supportedVsSchema = z.array(z.string());

export const marketChartSchema = z.object({
  prices: z.array(z.tuple([z.number(), z.number().nullable()])),
});

export const simplePriceSchema = z.record(
  z.string(),
  z.object({
    ngn: z.number().positive(),
    usd: z.number().positive(),
    last_updated_at: z.number().int().positive(),
  }),
);

export const exchangeRatesSchema = z.object({
  rates: z.record(z.string(), z.object({ name: z.string(), unit: z.string(), value: z.number(), type: z.string() })),
});

export const categoriesListSchema = z.array(z.object({ category_id: z.string(), name: z.string() }));

export const coinsMarketsSchema = z.array(z.object({ id: z.string(), symbol: z.string(), name: z.string() }));

export const coinsListWithPlatformsSchema = z.array(
  z.object({
    id: z.string(),
    symbol: z.string(),
    name: z.string(),
    platforms: z.record(z.string(), z.string().nullable()).optional(),
  }),
);

export const coinDetailSchema = z.object({
  id: z.string(),
  symbol: z.string(),
  name: z.string(),
  platforms: z.record(z.string(), z.string().nullable()).optional(),
  detail_platforms: z
    .record(
      z.string(),
      z.object({ decimal_place: z.number().nullable().optional(), contract_address: z.string().nullable().optional() }),
    )
    .optional(),
  categories: z.array(z.string().nullable()).optional(),
});

const ref = z.object({ data: z.object({ id: z.string(), type: z.string() }).nullable() });
const numStr = z.union([z.string(), z.number()]).nullable().optional();

export const onchainTokenSchema = z.object({
  data: z.object({
    id: z.string(),
    attributes: z.object({
      address: z.string(),
      name: z.string().nullable(),
      symbol: z.string().nullable(),
      decimals: z.number().nullable().optional(),
      coingecko_coin_id: z.string().nullable().optional(),
    }),
    relationships: z
      .object({ top_pools: z.object({ data: z.array(z.object({ id: z.string(), type: z.string() })) }).optional() })
      .optional(),
  }),
  included: z.array(z.unknown()).optional(),
});

export const onchainPoolSchema = z.object({
  id: z.string(),
  type: z.string(),
  attributes: z.object({
    address: z.string(),
    name: z.string(),
    reserve_in_usd: numStr,
    base_token_price_usd: numStr,
    quote_token_price_usd: numStr,
    base_token_balance: numStr,
    base_token_liquidity_usd: numStr,
    quote_token_balance: numStr,
    quote_token_liquidity_usd: numStr,
  }),
  relationships: z.object({
    base_token: ref,
    quote_token: ref,
    dex: ref.optional(),
  }),
});
export type OnchainPool = z.infer<typeof onchainPoolSchema>;

export const onchainIncludedTokenSchema = z.object({
  id: z.string(),
  type: z.literal('token'),
  attributes: z.object({ address: z.string(), symbol: z.string().nullable(), name: z.string().nullable() }),
});

export const onchainPoolsSchema = z.object({
  data: z.array(onchainPoolSchema),
  included: z.array(z.unknown()).optional(),
});
