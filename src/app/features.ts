/**
 * Feature flags.
 *
 * wallet: Wallet Standard connect, verified balances and devnet pots.
 * mainnetFunding: OFF. Mainnet is read-only (balances, exit checks). Funding a
 * pot with real assets stays disabled until it has been audited for that; do
 * not switch this on in this build.
 */
export const FEATURES = {
  wallet: true,
  mainnetFunding: false,
} as const;

export const REPO_URL = 'https://github.com/ace-coderr/ilepot';
export const COINGECKO_URL = 'https://www.coingecko.com/en/api';
