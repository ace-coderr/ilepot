/**
 * Feature flags. The Solana wallet layer (connect, fund a pot, track it
 * on-chain) lands next; until then every wallet surface stays hidden and
 * pages say plainly that funding arrives with wallet support.
 */
export const FEATURES = {
  wallet: false,
} as const;

export const REPO_URL = 'https://github.com/ace-coderr/ilepot';
export const COINGECKO_URL = 'https://www.coingecko.com/en/api';
