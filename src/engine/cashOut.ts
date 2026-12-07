/**
 * Cash-out rate override. CoinGecko's NGN prices use its own USD→NGN rate.
 * The rate a user actually gets when cashing out (P2P, an exchange, a bank)
 * can differ. These helpers expose that gap instead of hiding it.
 */

export interface CashOutGap {
  coingeckoNgnPerUsd: number;
  userNgnPerUsd: number;
  /** user / coingecko − 1. Negative means the user gets fewer naira per dollar. */
  gapPct: number;
  /** Naira difference per US dollar cashed out (user − coingecko). */
  gapNgnPerUsd: number;
}

function assertRate(name: string, v: number): void {
  if (!Number.isFinite(v) || v <= 0) throw new Error(`${name} must be a positive number`);
}

export function cashOutGap(coingeckoNgnPerUsd: number, userNgnPerUsd: number): CashOutGap {
  assertRate('coingeckoNgnPerUsd', coingeckoNgnPerUsd);
  assertRate('userNgnPerUsd', userNgnPerUsd);
  return {
    coingeckoNgnPerUsd,
    userNgnPerUsd,
    gapPct: userNgnPerUsd / coingeckoNgnPerUsd - 1,
    gapNgnPerUsd: userNgnPerUsd - coingeckoNgnPerUsd,
  };
}

/**
 * Re-prices a dollar-backed holding valued in NGN at CoinGecko's rate into
 * NGN at the user's cash-out rate. Do not apply to naira cash.
 */
export function applyCashOutRate(valueNgnAtCoingecko: number, coingeckoNgnPerUsd: number, userNgnPerUsd: number): number {
  assertRate('coingeckoNgnPerUsd', coingeckoNgnPerUsd);
  assertRate('userNgnPerUsd', userNgnPerUsd);
  if (!Number.isFinite(valueNgnAtCoingecko) || valueNgnAtCoingecko < 0) throw new Error('value must be ≥ 0');
  return (valueNgnAtCoingecko * userNgnPerUsd) / coingeckoNgnPerUsd;
}
