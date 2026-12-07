# Devnet mints

Pots are funded on **Solana devnet** in this build. Devnet tokens have **no value**. Mainnet is read-only
(balances and exit checks), and mainnet funding is behind a flag that is off (`FEATURES.mainnetFunding` in
`src/app/features.ts`).

| Asset | Devnet | Source |
|---|---|---|
| SOL | native (no mint) | — |
| USDC | `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU` (6 decimals) | Circle, official USDC contract addresses, Solana Devnet: https://developers.circle.com/stablecoins/usdc-contract-addresses (read 7 Dec 2026) |
| Tokenized gold | none | No gold issuer publishes a devnet mint. Gold stays plannable; gold funding is mainnet-only and not enabled |

The devnet USDC mint is the constant `DEVNET_USDC_MINT` in `src/lib/solana-core.ts`. It is the only devnet token
IléPot reads or accepts; balances and contributions are matched by this mint address, never by symbol.

Mainnet mints are not listed here: they come from the CoinGecko snapshot (`data/live/mints.json`, CoinGecko
platform addresses cross-checked with CoinGecko's onchain token records). See [verification.md](verification.md).

## Getting test funds

* **Devnet SOL:** https://faucet.solana.com. The public RPC faucet (`requestAirdrop` on `api.devnet.solana.com`)
  answered `410 Gone: The RPC faucet is closed on this cluster` on 7 Dec 2026, so devnet SOL must be requested by
  a person on that page (it is protected against bots).
* **Devnet USDC:** https://faucet.circle.com, network "Solana Devnet". Also person-only.
