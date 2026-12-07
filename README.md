# IléPot

**A naira bill planner on Solana.** Enter a naira bill (rent, school fees) and its due date. IléPot backtests, on
real CoinGecko price history priced in NGN, whether saving monthly into **naira cash, USDC, tokenized gold or SOL**
would have covered that bill. It then solves the monthly amount you need, checks how much you could actually sell
on Solana, and keeps your saved plans on their schedule. Funding a pot on-chain comes later.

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
| Wallet connection, funding a pot, on-chain tracking on Solana | **Not built yet.** The wallet button is behind a feature flag that is off. |

## Setup

Requires Node 20.12+ (CI uses Node 24).

```bash
npm ci
npm test                      # engine, data, font and interface tests
npm run fetch:live            # download the public live snapshot into data/live (no key needed)
npm run dev                   # http://localhost:5173/ilepot/
npm run build && npm run preview   # production build at http://localhost:4173/ilepot/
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
| `npm run scan:secrets -- dist` | Fails if any tracked file or the built bundle contains a CoinGecko-key-like token |
| `npm run typecheck`, `npm test`, `npm run build` | The usual |

### Repository layout

```
src/engine/   pure planner functions, no I/O (unit-tested with hand-computed fixtures)
src/data/     zod schemas for the snapshot files + browser loaders
src/app/      shell, routing, snapshot and bill state, motion preferences, feature flags
src/pages/    Landing, Bill, History Lab, Plan, Pot, Exit, Method
src/components/ charts, gauge, form fields, icons and the wordmark (all inline SVG)
src/visuals/  the landing dashboard and exit-liquidity hub (lazy-loaded)
src/lib/      pure UI logic: formatting, bill validation and storage, scenarios, derived stats (tested)
src/styles/   design tokens, styles, self-hosted fonts
scripts/      Node/TypeScript: CoinGecko client, verify, snapshot, audit, secret scan
data/history/ committed NGN daily history (changes only when CoinGecko's data does)
data/live/    prices, mints, pools: regenerated every run and deployed, not committed
docs/         verification and audit reports
```

### Automation

* **CI** (`.github/workflows/ci.yml`, every push and PR): typecheck, tests, build, a secret scan of the repo and the
  built bundle, and gitleaks over the full git history and the bundle, with a custom rule for `CG-…` keys.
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
| Landing | A live example-bill dashboard (the real engine on the real snapshot: change amount, months, asset), stats computed from the data, the exit-liquidity hub, and a methods and risks FAQ |
| Bill | Amount, due date and yearly increase, with validation; saved in this browser only |
| History Lab | The backtest: cover rate gauge, worst shortfall, p10, median, independent years, the float regime split, outcome bars and the NGN price line. Starts Nov 2020 by default; a switch adds single-source data with a warning |
| Plan | The 90% cover solver for naira cash, USDC, tokenized gold and SOL. Gold is chosen by USDC-side depth, and issuer-managed depth (DGLD) is flagged. Plans can be saved |
| Pot | Saved plans with their schedule and status, re-checked against today's snapshot. No balances: funding arrives with wallet support |
| Exit | Estimated slippage per verified mint for a sell size in ₦ or $, CLMM flags, and your own cash-out rate |
| Method | The method, data sources and status, the verification report, and known limits |

Covered vs shortfall is shown as solid vs hatched, with legends and text labels, so every chart reads in
greyscale. Animations use Motion and switch off with the OS reduced-motion setting or the footer switch. Fonts are
self-hosted (Inter Tight, IBM Plex Mono); a test checks both include the ₦ and é glyphs.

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

Data by [CoinGecko API](https://www.coingecko.com/en/api). The attribution appears on every page that shows
CoinGecko data, and in every snapshot file (`attribution` field).

## How Solana is used

**Built now:**

* **Verified mints.** Gold tokens on Solana are discovered from CoinGecko's `tokenized-gold` category and each
  coin's `platforms.solana` address. They are never hardcoded and never matched by symbol: many unrelated Solana
  tokens reuse the PAXG/XAUT symbols. Every mint is stored with its CoinGecko id and cross-checked against
  GeckoTerminal's `coingecko_coin_id`. USDC and wrapped SOL mints come from the same platform data.
* **Exit depth.** The engine estimates the price impact of selling a pot of a given USD size into USDC on Solana.
  It uses only the **quote-side (USDC) reserves** of each pool. Headline `reserve_in_usd` counts both sides and can
  be badly misleading. In the 7 Dec 2026 verification, XAUt0's pools showed about $1.54 million of headline
  reserves but only about $6,500 of USDC to sell into, and a fake "MONERO / USDC" pool showed about $5.9 billion
  headline against about $7,000 of USDC. The estimate is labelled as a constant-product approximation. It is never presented as a
  quote, and pools with concentrated liquidity are flagged.
* **Jupiter.** A keyless Jupiter quote endpoint (`lite-api.jup.ag/swap/v1/quote`) is reachable from Node, as
  recorded in [docs/verification.md](docs/verification.md). Jupiter quotes are not wired into the engine yet, so
  sell depth is the pool-reserve estimate, labelled as such.

**Not built yet:** wallet connection, funding a pot, swaps, and on-chain tracking of a funded pot. Nothing in this
repository signs or sends a Solana transaction.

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
