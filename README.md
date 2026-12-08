# IléPot

**A naira bill planner on Solana.** Enter a naira bill (rent, school fees) and its due date. IléPot backtests, on
real CoinGecko price history priced in NGN, whether saving monthly into **naira cash, USDC, tokenized gold or SOL**
would have covered that bill. It then solves the monthly amount you need, checks how much you could actually sell
on Solana, and turns a USDC or SOL plan into a **pot** you fund on Solana devnet (test funds, no value), with
progress read back from the chain and checked by a strict verifier.

Live: **https://ace-coderr.github.io/ilepot/**

Screenshots later.

Entry for **Long Tail (Superteam Earn × CoinGecko API)**, Trading & Financial Markets track.

---

## Status

| Part | State |
|---|---|
| Planner engine (`src/engine`): coverage backtest, cash baseline, plan solver, exit depth, cash-out rate | Built, unit-tested |
| Data layer (`src/data`, `scripts/`): CoinGecko snapshots validated with zod | Built |
| Hourly snapshot → build → GitHub Pages deploy | Built |
| Planner interface (`src/app`, `src/pages`, `src/components`, `src/visuals`, `src/lib`) | Built, tested, audited ([docs/audit.md](docs/audit.md) §7) |
| Solana layer (`src/solana`, `src/lib/verify.ts`, `src/lib/pot.ts`): Wallet Standard connect, verified balances, devnet pots, Solana Pay, on-chain verification, live exit quotes | Built, unit-tested, browser-tested, audited ([docs/audit.md](docs/audit.md) §9). Devnet funding only; mainnet is read-only and mainnet funding is off |
| Devnet end-to-end proof (`npm run devnet:e2e`) | Passed on 7 Dec 2026: seven real devnet transactions, each accepted or rejected as expected ([docs/devnet-proof.md](docs/devnet-proof.md)) |
| MCP server (`mcp/`): six read-only tools that run the same engine and verifier for AI agents, over stdio, keyless | Built, tested in CI ([docs/mcp.md](docs/mcp.md), [docs/audit.md](docs/audit.md) §12) |
| Browser checks (`npm run check:ui`): both motion tiers, keyboard focus, AA contrast, console, 404s, overflow, wallet paths, and the exit hub (detail cards, hidden table, six widths, numbers traced to a changed snapshot) | Run in CI on every push ([docs/audit.md](docs/audit.md) §10, §11) |

## Setup

Requires Node 20.12+ (CI uses Node 24).

```bash
npm ci
npm test                      # engine, data, font and interface tests
npm run fetch:live            # download the public live snapshot into data/live (no key needed)
npm run dev                   # http://localhost:5173/ilepot/
npm run build && npm run preview   # production build at http://localhost:4173/ilepot/
npm run devnet:e2e            # real devnet transactions through the app's builder and verifier (needs devnet SOL, see below)
```

`data/history` is committed, so the backtests work straight from a clone. `data/live` (prices, verified mints,
pools) is not committed: `npm run fetch:live` copies the public JSON the deployed site already serves, validated
against the same schemas. Without it the pages that need live data say so.

To regenerate the data yourself you need a CoinGecko Pro key:

```bash
cp .env.example .env          # then put your CoinGecko Pro key in .env (gitignored)
npm run snapshot              # fetch and validate data/*.json
```

`.env.example`:

```
COINGECKO_API_KEY=
# optional PUBLIC Solana RPC overrides (compiled into the site; keyed URLs are ignored)
VITE_SOLANA_RPC_DEVNET=
VITE_SOLANA_RPC_MAINNET=
```

The key is read only from the `COINGECKO_API_KEY` environment variable: from `.env` locally and from the Actions
secret of the same name in CI. It is sent only in the `x-cg-pro-api-key` header. It is never logged or committed,
and it never ships to the browser: the site is static and reads only pre-built JSON snapshots.

| Script | What it does |
|---|---|
| `npm run verify:cg` | Checks every CoinGecko capability the app relies on and writes [docs/verification.md](docs/verification.md) |
| `npm run snapshot` | Fetches NGN history, prices, verified mints and pool depth; validates everything; writes `data/` all-or-nothing |
| `npm run fetch:live` | Downloads the deployed site's public `data/live/*.json` for local development; validates it; no key |
| `npm run audit:spotcheck` | Recomputes 5 backtest windows from CoinGecko's separate `/coins/{id}/history` endpoint and writes them into [docs/audit.md](docs/audit.md) |
| `npm run scan:secrets -- dist` | Fails if any tracked file or the built bundle contains a CoinGecko-key-like token, a Solana private key or a keyed RPC URL |
| `npm run devnet:e2e` | Sends real devnet instalments (correct and deliberately wrong) with throwaway in-memory keys, verifies them from the chain and writes `docs/devnet-proof.md` (written only by a successful run) |
| `npm run check:ui` | Browser checks on the built site with a local Chrome (see [docs/audit.md](docs/audit.md) §10); `npx tsx scripts/ui-check.ts shots <dir>` saves screenshots of every page at six widths and four states; `npx tsx scripts/ui-check.ts hub` runs the hub checks alone |
| `npm run mcp:build`, `npm run mcp:start`, `npm run mcp:test` | Build the MCP server to `mcp/dist/server.js`, start it on stdio, run its tool, parity and protocol tests ([docs/mcp.md](docs/mcp.md)) |
| `npm run size` | First-download size of the landing page from `dist/` |
| `npm run icons` | Regenerates the favicon set and the social card in `public/` from the pot mark (needs a local Chrome) |
| `npm run typecheck`, `npm test`, `npm run build` | The usual |

### Repository layout

```
src/engine/   pure planner functions, no I/O (unit-tested with hand-computed fixtures)
src/data/     zod schemas for the snapshot files + browser loaders
src/app/      shell, routing, snapshot, bill, cluster/wallet and pot state, motion preferences, feature flags
src/pages/    Landing, Bill, History Lab, Plan, Pot, Exit, Method
src/components/ charts, gauge, form fields, icons and the wordmark (all inline SVG)
src/visuals/  the landing dashboard and exit-liquidity hub (lazy-loaded)
src/lib/      pure logic: formatting, bills, scenarios, derived stats, Solana helpers, pots, the verifier (tested)
src/solana/   the lazy Solana chunk: RPC, transaction builder, SPL instructions, Wallet Standard, Jupiter quote
src/styles/   design tokens, styles, self-hosted fonts
scripts/      Node/TypeScript: CoinGecko client, verify, snapshot, audit, secret scan, devnet e2e
mcp/          the MCP server: tools over the engine and verifier, guarded fetch, tests, fixture snapshot
data/history/ committed NGN daily history (changes only when CoinGecko's data does)
data/live/    prices, mints, pools: regenerated every run and deployed, not committed
docs/         verification, audit, devnet mints, devnet proof and the MCP server
```

### Automation

* **CI** (`.github/workflows/ci.yml`, every push and PR): typecheck, tests, build, the MCP server's build and tests,
  a secret scan of the repo, the built bundle and the built MCP server, and gitleaks over the full git history, the
  bundle and the MCP server, with a custom rule for `CG-…` keys.
* **Snapshot and deploy** (`.github/workflows/snapshot-deploy.yml`, hourly, manual, and on push to `main`):
  snapshot → commit `data/history` only if it changed → build → scan → deploy to GitHub Pages. This is one
  workflow because pushes made with `GITHUB_TOKEN` do not trigger other workflows.
* **Verify and audit** (`.github/workflows/verify.yml`, manual): runs `verify:cg` and `audit:spotcheck` with the
  Actions secret and commits the two reports.

Workflow permissions are least-privilege: `contents: read` for CI; `contents: write` only for the jobs that commit
data or docs; `pages: write` and `id-token: write` only for the deploy job.

## The interface

A static, dark, monochrome single-page app. Everything runs in the browser on the snapshot files; there is no
backend and no account.

| Page | What it does |
|---|---|
| Landing | A live example-bill dashboard (the real engine on the real snapshot: change amount, months, asset), stats computed from the data, the exit-liquidity hub (USDC-side depth per mint on a log scale, with a detail card per token that links to the Exit page), and a methods and risks FAQ |
| Bill | Amount, due date and yearly increase, with validation; saved in this browser only |
| History Lab | The backtest: cover rate gauge, worst shortfall, p10, median, independent years, the float regime split, outcome bars and the NGN price line. Starts Nov 2020 by default; a switch adds single-source data with a warning |
| Plan | The 90% cover solver for naira cash, USDC, tokenized gold and SOL. Gold is chosen by USDC-side depth, and issuer-managed depth (DGLD) is flagged. Plans can be saved; USDC and SOL plans can be saved as a pot. A "you hold" line shows the connected wallet's verified balances |
| Pot | Wallet and network, verified balances, and each pot: its plan hash, pot address, funded vs scheduled instalments (solid vs hatched) read from the chain, the next instalment, "Sign in wallet" and Solana Pay QR funding, contributions with explorer links, and transactions not counted with the reason |
| Exit | Estimated slippage per verified mint for a sell size in ₦ or $, a live Jupiter quote next to it (labelled by source), CLMM and issuer-managed flags, and your own cash-out rate |
| Method | The method, how funding is verified (and what the memo does not prove), data sources and status, the verification report, and known limits |

Covered vs shortfall is shown as solid vs hatched, with legends and text labels, so every chart reads in
greyscale. Animations use Motion and switch off with the OS reduced-motion setting or the footer switch. Fonts are
self-hosted (Inter Tight, IBM Plex Mono); a test checks both include the ₦ and é glyphs.

## Use it from an AI agent

The repo includes an MCP server (`mcp/`) so an AI agent can run the same analysis the site runs: the same engine,
scenario defaults, snapshot schemas and verifier, imported rather than copied. It runs locally over stdio, reads the
public snapshot (no key), and only reads: nothing is signed, sent or written.

```sh
npm ci
npm run mcp:build
```

Then point any MCP client at `node /absolute/path/to/ilepot/mcp/dist/server.js`. The tools are `data_status`,
`backtest_cover`, `solve_plan`, `exit_check`, `verify_pot` and `explain_limits`. Every result carries the CoinGecko
attribution, the snapshot time, the engine's caveats and the line "Backtests show what would have happened, not what
will." Setup, settings, every tool's inputs and real example outputs are in [docs/mcp.md](docs/mcp.md).

## How the CoinGecko API is used

All calls go to `https://pro-api.coingecko.com/api/v3`. They are paced under the 500 requests/minute plan limit
(at most one request every 150 ms) and retried on 429 and 5xx with exponential backoff that honours `Retry-After`.
Every response is validated with zod before use.

| Endpoint | Used for |
|---|---|
| `/ping`, `/simple/supported_vs_currencies` | Reachability; confirms `ngn` is supported |
| `/coins/{id}/market_chart/range?vs_currency=ngn&interval=daily` | Daily NGN history for `usd-coin`, `pax-gold`, `tether-gold`, `solana`: the backtest input |
| `/simple/price?vs_currencies=ngn,usd` | Current prices |
| `/exchange_rates` | CoinGecko's USD→NGN rate, the reference for the cash-out rate override |
| `/coins/categories/list`, `/coins/markets?category=tokenized-gold` | Every tokenized-gold coin CoinGecko tracks |
| `/coins/list?include_platform=true`, `/coins/{id}` | Solana mint addresses and decimals, taken **only** from CoinGecko platform data |
| `/onchain/networks/solana/tokens/{mint}` | Cross-check: GeckoTerminal maps the mint back to the same CoinGecko id |
| `/onchain/networks/solana/tokens/{mint}/pools` | The pools for each verified mint |
| `/onchain/networks/solana/pools/multi/{addresses}?include_composition=true` | Per-side pool balances: the USDC side is the sell depth |
| `/onchain/search/pools` | Verification only: counts same-symbol impostor tokens |
| `/coins/{id}/history?date=` | Audit only: an independent re-pricing of backtest windows |

How this data feeds the Solana layer: **mint addresses** come only from CoinGecko's platform data
(`/coins/list?include_platform=true`, `/coins/{id}`), cross-checked with `/onchain/networks/solana/tokens/{mint}`;
they decide which balances count on mainnet and which mints the Exit page quotes. **Pool and depth data**
(`/onchain/.../tokens/{mint}/pools`, `/onchain/.../pools/multi` with composition) give the USDC-side sell depth
behind the exit estimate and the gold ranking. **Prices** (`/simple/price`) convert each pot's naira instalment
into token units at the snapshot price recorded in the plan commitment.

Data by [CoinGecko API](https://www.coingecko.com/en/api). The attribution appears on every page that shows
CoinGecko data, and in every snapshot file (`attribution` field).

## How Solana is used

Everything below runs in the browser against public RPCs. There is no backend and no custom Solana program.
**Devnet funds have no value. Mainnet is read-only in this build; mainnet funding is behind a flag that is off.**

* **Network pill.** Always visible: `Devnet · test funds, no value` (funding on) or `Mainnet · read-only`
  (balances and exit checks only). RPCs are the public endpoints, or a public override from
  `VITE_SOLANA_RPC_DEVNET` / `VITE_SOLANA_RPC_MAINNET`; a URL that looks keyed is refused. Solana's public
  mainnet RPC refuses requests from web pages (HTTP 403, tested), so the live site reads mainnet through
  PublicNode's keyless public RPC (`https://solana-rpc.publicnode.com`), set as the `VITE_SOLANA_RPC_MAINNET`
  repository variable. Its genesis hash is checked before any balance is shown. A local build without the
  variable falls back to Solana's endpoint and says "RPC unreachable, retry" on mainnet.
* **Wallet.** Wallet Standard discovery, connect, disconnect and account changes, with no adapter library. The
  address is shown truncated, never logged, and not stored.
* **Verified balances.** SOL plus every verified mint, from both the Token and Token-2022 programs, matched by
  mint address only. On mainnet the mints come from the CoinGecko snapshot; on devnet the only token is Circle's
  devnet USDC ([docs/devnet-mints.md](docs/devnet-mints.md)). A token that copies a symbol is never counted.
* **Pots.** A pot is a saved USDC or SOL plan, a pot address (the connected wallet by default, or any address you
  check and confirm) and a random 32-byte reference key made in the browser. The plan (bill, due date, asset,
  mint, monthly amount, token amount per instalment, schedule, engine version, snapshot time) is written as
  canonical JSON and hashed with sha-256; the Pot page shows the hash and recomputes it.
* **Instalments.** Each instalment is one transaction: a SOL or SPL `TransferChecked` to the pot address with
  the reference key attached as a read-only account, plus a Memo v2 `ilepot:v1:<first 16 hex of the hash>:<n>`.
  Pay with **Sign in wallet** (the wallet signs; IléPot sends through its own devnet RPC, so it cannot land on
  another network) or **Solana Pay** (a transfer-request link and QR with the same reference and memo). States:
  checking, awaiting signature, pending, confirmed (at `confirmed` commitment) or failed, plus honest messages
  for no wallet, wrong network, rejected signature, insufficient balance and RPC down.
* **Verification from the chain only.** The Pot page asks the RPC for every signature that touched the reference
  key, fetches each transaction and runs a pure, unit-tested verifier. A transaction counts only if it is on the
  right cluster (genesis hash), succeeded, pays the right mint (or SOL) to the pot address, pays at least the
  instalment, carries this plan's memo, includes the reference, and has not been counted already. Everything
  else is listed as not counted, with the reason; underpayments show the exact shortfall. The commitment proves
  which plan was agreed, **not custody**: the pot address belongs to whoever holds its key.
* **Exit.** Next to the pool-reserve estimate, the Exit page can ask Jupiter's keyless quote API
  (`lite-api.jup.ag/swap/v1/quote`) for a live mainnet quote from the browser (tested: CORS is allowed). Each
  figure is labelled with its source; if the quote is blocked the page says so and keeps the estimate.
* **Exit depth and verified mints** (from CoinGecko, see below): gold mints are discovered from CoinGecko's
  `tokenized-gold` category and each coin's `platforms.solana` address, cross-checked with GeckoTerminal, never
  hardcoded and never matched by symbol. Sell depth uses only the **USDC side** of each pool: in the 7 Dec 2026
  verification XAUt0 showed about $1.54 million of headline reserves but only about $6,500 of USDC to sell into.

### Devnet proof

`npm run devnet:e2e` sends real devnet transactions through the same builder and verifier: a correct
instalment, an underpayment, a wrong recipient, a wrong mint, a failed transaction, an SPL-token instalment, a
cross-cluster check and a replay check, and writes the signatures and explorer links to
[`docs/devnet-proof.md`](docs/devnet-proof.md) (written only by a successful run).

**Status: passed on 7 Dec 2026.** Seven real devnet transactions, every one with an explorer link: the correct
instalment was accepted as instalment 1. The underpayment (exactly 1,000 lamports short), the wrong recipient, the
wrong mint and the failed transaction were each rejected with that reason. The SPL-token instalment was accepted.
The same transactions were rejected as "Wrong cluster" against a mainnet pot and counted once when replayed.

The public devnet RPC faucet answers `410 Gone: The RPC faucet is closed on this cluster`, so the script cannot
fund its own throwaway payer. To run it again, use `E2E_WAIT_SECONDS=1800 npm run devnet:e2e` and, while it
waits, send at least 0.2 devnet SOL to the throwaway address it prints (from https://faucet.solana.com or any
devnet wallet).

## The engine

All in `src/engine`, pure TypeScript, no I/O:

* **Coverage backtest.** For every historical start date, dollar-cost-average a monthly NGN contribution into a
  weighted mix (naira cash, USDC, gold, SOL) for N months. Then compare the NGN value on the due date with the bill,
  with optional yearly escalation. It returns the cover rate, the worst shortfall, the p10 and median outcomes, and
  the **number of independent years and non-overlapping windows**. Daily start dates overlap heavily, so the
  window count is never presented as a sample size.
* **Naira float regime.** Windows that start before **14 June 2023**, when the naira was floated, are flagged and
  summarised separately. Before that date CoinGecko's NGN prices reflect a managed official rate.
* **Cash baseline.** Naira held as cash while the bill escalates.
* **Plan solver.** Finds the smallest whole-naira monthly amount that reaches a target cover rate (default 90%),
  by bisection.
* **Exit depth.** Estimates price impact from quote-side reserves. See above.
* **Cash-out rate override.** Shows the gap between CoinGecko's NGN rate and a rate the user enters (for example a
  P2P rate), and re-prices dollar holdings at that rate.

## Data caveats

* **NGN conversion is CoinGecko's.** CoinGecko derives NGN prices from its own USD→NGN rate. That rate can differ
  from what you get from a bank, an exchange or P2P, which is why the cash-out rate override exists.
* **Pre-float history is a different regime.** Before June 2023 the official rate was managed and differed from the
  parallel market. Backtests flag those windows rather than mixing them silently with the rest.
* **Overlapping windows.** A backtest over a few years has only a few independent outcomes, however many start
  dates it tests. IléPot reports both numbers.
* **History length.** CoinGecko's NGN daily history starts on **2018-10-04 for USDC, 2019-09-15 for PAXG,
  2020-01-25 for XAUT and 2020-04-10 for SOL** (see [docs/verification.md](docs/verification.md)). That is six to
  eight years: only a handful of independent outcomes for multi-year plans. The app computes this span from the
  loaded files rather than quoting it.
* **One call, not chunks.** For `vs_currency=ngn`, one `market_chart/range` call returns the full daily range,
  while 365-day chunks silently drop everything before 2020-10-15. The snapshot uses one call per asset.
* **Pre-October-2020 NGN data has one source.** CoinGecko's per-date `/coins/{id}/history` endpoint has no NGN
  price before 2020-10-15. NGN values before then come only from `market_chart/range`, so they could not be
  cross-checked independently. They are plausible (USDC at about ₦360, the official rate of the time), and they
  all fall in the flagged pre-float regime.
* **USDC exits only.** Sell depth counts pools whose counter token is the CoinGecko-verified USDC mint. USDT and
  other pairs are listed in the snapshot but not counted.
* **No costs modelled.** The backtest ignores fees, spreads, slippage, taxes, and interest on naira savings.
* **Exit depth is an estimate.** It uses snapshot pool reserves and a constant-product model. It is not a live
  quote, and concentrated-liquidity pools can behave differently.
* **Snapshots are scheduled hourly.** GitHub can delay scheduled runs, so live prices and pools can be older than
  an hour. Every chart and the footer show the snapshot's age.

## Not financial advice

IléPot is an educational planning tool. Backtests show what would have happened in the past, not what will happen.
Crypto assets, tokenized gold and the naira can all lose value. Nothing here is investment, financial or tax advice.
