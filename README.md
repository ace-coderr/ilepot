# IléPot

**A naira bill planner on Solana.** Enter a naira bill (rent, school fees) and its due date. IléPot backtests, on
real CoinGecko price history priced in NGN, whether saving monthly into **naira cash, USDC, tokenized gold or SOL**
would have covered that bill. It then solves the monthly amount you need, checks how much you could actually sell
on Solana, and (later) tracks a funded pot on-chain.

Live: **https://ace-coderr.github.io/ilepot/** (currently a temporary *Data status* page; see [Status](#status)).

Entry for **Long Tail (Superteam Earn × CoinGecko API)**, Trading & Financial Markets track.

---

## Status

| Part | State |
|---|---|
| Planner engine (`src/engine`): coverage backtest, cash baseline, plan solver, exit depth, cash-out rate | Built, unit-tested |
| Data layer (`src/data`, `scripts/`): CoinGecko snapshots validated with zod | Built |
| Hourly snapshot → build → GitHub Pages deploy | Built |
| Product UI | **Not built yet.** The site shows a plain, temporary *Data status* page with the real snapshot data. |
| On-chain pot tracking on Solana | **Not built yet.** |

## Setup

Requires Node 20.12+ (CI uses Node 24).

```bash
npm ci
cp .env.example .env          # then put your CoinGecko Pro key in .env (gitignored)
npm test                      # engine + client tests
npm run snapshot              # fetch and validate data/*.json (needs the key)
npm run dev                   # http://localhost:5173/ilepot/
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
| `npm run audit:spotcheck` | Recomputes 5 backtest windows from CoinGecko's separate `/coins/{id}/history` endpoint and writes them into [docs/audit.md](docs/audit.md) |
| `npm run scan:secrets -- dist` | Fails if any tracked file or the built bundle contains a CoinGecko-key-like token |
| `npm run typecheck`, `npm test`, `npm run build` | The usual |

### Repository layout

```
src/engine/   pure planner functions, no I/O (unit-tested with hand-computed fixtures)
src/data/     zod schemas for the snapshot files + browser loaders
src/web/      the temporary Data status page (replaceable wholesale)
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
  eight years: only a handful of independent outcomes for multi-year plans.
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
* **Snapshots are hourly.** Live prices and pools are at most about an hour old when the site deploys, and the page
  shows how old they are.

## Not financial advice

IléPot is an educational planning tool. Backtests show what would have happened in the past, not what will happen.
Crypto assets, tokenized gold and the naira can all lose value. Nothing here is investment, financial or tax advice.
