# IléPot

**A naira bill planner on Solana.** You enter a dated naira bill, such as rent or school fees. IléPot backtests saving
for it every month in **naira cash, USDC, tokenized gold or SOL** on real CoinGecko price history priced in NGN. The
plan solver finds the monthly amount that would have covered the bill from 90% of past start dates. Exit Check
measures how much of each token you could sell into USDC on Solana. A USDC or SOL plan becomes a **pot** that you fund
on Solana devnet, and the site checks the funding from the chain.

[Data provided by CoinGecko](https://www.coingecko.com/en/api)

**Live:** https://ace-coderr.github.io/ilepot/

Entry for **Long Tail (Superteam Earn × CoinGecko API)**.

| | |
|---|---|
| ![Landing page: the headline and the start of the example-bill dashboard](docs/screenshots/01-landing.png) | ![History Lab: the example bill, the cover-rate gauge and the outcome statistics](docs/screenshots/02-history-lab.png) |
| **Landing** | **History Lab:** the backtest of the example bill |
| ![Plan: the monthly amount for 90% cover for each option, as bars and a table](docs/screenshots/03-plan.png) | ![Exit Check: USDC-side depth per verified mint with live Jupiter quotes](docs/screenshots/04-exit-check.png) |
| **Plan:** the monthly amount for 90% cover | **Exit Check:** USDC-side depth, with live quotes |

Screenshots from the live site at 1440×900 with no wallet connected.

## What it does not do

* **It is not financial advice.** It is an educational planning tool.
* **A backtest is not a forecast.** It shows what would have happened in the past, not what will happen.
* **Funding is devnet only.** Devnet funds have no value. Mainnet funding is behind a flag that is off.
* **Mainnet is read-only.** It is used for balances and Exit Check quotes only.
* **The memo proves the agreed plan, not custody.** The pot address belongs to whoever holds its key.

## Setup

**Requires Node 22.22+ (22.x), 24.x or 26+: `^22.22.0 || ^24.0.0 || >=26.0.0`, the `engines` range in `package.json`. Node 23 and 25 are not supported.** The repo's `.nvmrc` pins Node 24, which CI uses.

```sh
git clone https://github.com/ace-coderr/ilepot.git
cd ilepot
nvm use
npm ci
npm test
npm run fetch:live
npm run dev
```

* `nvm use` switches to the Node version in `.nvmrc`. Skip it if you already run a supported Node.
* `npm test` runs the engine, data, verifier, Solana and interface tests.
* `npm run fetch:live` copies the deployed site's public live snapshot into `data/live`. It needs no key, and it
  validates the files against the app's own schemas. `data/history` is already committed, so backtests work without
  it, but the pages that need live prices, mints or pools say so until it has run.
* `npm run dev` serves the app at http://localhost:5173/ilepot/.

To build and serve the production build:

```sh
npm run build
npm run preview
```

`npm run preview` serves `dist/` at http://localhost:4173/ilepot/. `npm run typecheck` type-checks the app, the
scripts and the MCP server.

**MCP server.** `mcp/` holds a local, read-only MCP server that runs the same engine and verifier for AI agents, over
stdio, with no key. See [docs/mcp.md](docs/mcp.md).

```sh
npm run mcp:build
npm run mcp:test
npm run mcp:start
```

`mcp:start` prints one status line (on stderr), then waits for an MCP client on stdin. To use it, point a client at
`node /absolute/path/to/ilepot/mcp/dist/server.js`.

**Other scripts**

| Script | What it does |
|---|---|
| `npm run snapshot` | Fetches and validates all CoinGecko data and writes `data/` all-or-nothing. Needs `COINGECKO_API_KEY` |
| `npm run verify:cg` | Checks every CoinGecko capability the app relies on and writes [docs/verification.md](docs/verification.md). Needs the key |
| `npm run audit:spotcheck` | Re-prices 5 backtest windows from CoinGecko's separate `/coins/{id}/history` endpoint, into [docs/audit.md](docs/audit.md). Needs the key |
| `npm run scan:secrets -- dist` | Fails if a tracked file or the build contains a CoinGecko key, a Solana secret key or a keyed RPC URL |
| `npm run check:ui` | Browser checks on `dist/` with a local Chrome: both motion tiers, focus, contrast, console, 404s, overflow, wallet paths ([docs/audit.md](docs/audit.md) §10–11) |
| `npm run devnet:e2e` | Sends real devnet instalments with throwaway in-memory keys and writes [docs/devnet-proof.md](docs/devnet-proof.md). Needs devnet SOL |
| `npm run size` | The landing page's first-download size from `dist/` |

## Environment variables

None are needed to run, test or build the site, or to run the MCP server. They are listed in
[`.env.example`](.env.example). A local, gitignored `.env` is read by `snapshot`, `verify:cg` and `audit:spotcheck`, and
by Vite for the `VITE_` ones. Set the others in the shell.

| Variable | Read by | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | `snapshot`, `verify:cg`, `audit:spotcheck`, `scan:secrets` | CoinGecko Pro key. **In CI it exists only as an Actions secret.** Never in the browser bundle |
| `VITE_SOLANA_RPC_DEVNET` | the site build | Optional keyless public devnet RPC. Keyed URLs are ignored |
| `VITE_SOLANA_RPC_MAINNET` | the site build | Optional keyless public mainnet RPC. The live site sets it as a repository variable, not a secret |
| `ILEPOT_LIVE_BASE` | `fetch:live` | Where to download the live snapshot from. Default: the deployed site |
| `ILEPOT_DATA_DIR` | MCP server | Read the snapshot from this local folder |
| `ILEPOT_DATA_URL` | MCP server | Read the snapshot from this plain https URL instead of the deployed site |
| `ILEPOT_MAX_AGE_HOURS` | MCP server | Refuse snapshots older than this many hours. Default 48 |
| `ILEPOT_MCP_LIVE` | `mcp:test` | Set to 1 to run the opt-in live test |
| `ILEPOT_MCP_PRINT` | `mcp:test` | Set to 1 to print the live test's tool outputs |
| `E2E_WAIT_SECONDS` | `devnet:e2e` | How long to wait for the throwaway payer to be funded |
| `CHROME` | `check:ui`, `icons` | Path to Chrome or Chromium if it is not found |
| `WIDTHS` | `ui-check.ts shots` | Screenshot widths |
| `STATES` | `ui-check.ts shots` | Screenshot states |
| `ROUTES` | `ui-check.ts shots` | Screenshot routes |
| `TIER` | `ui-check.ts shots` | Motion tier, `full` or `soft` |
| `CLIP` | `ui-check.ts shots` | Selector to clip each screenshot to |
| `OPEN` | `ui-check.ts shots` | Selector to click before each screenshot |

## How the CoinGecko API is used

All CoinGecko data is fetched by **`npm run snapshot` in the hourly GitHub Actions workflow**
([snapshot-deploy.yml](.github/workflows/snapshot-deploy.yml)). The Pro key exists only as the `COINGECKO_API_KEY`
Actions secret. It is sent only in the `x-cg-pro-api-key` header to `https://pro-api.coingecko.com/api/v3`, and it
never reaches the browser. Calls are paced at one every 150 ms or more, under the plan's 500 a minute. They are
retried on 429 and 5xx with backoff that honours `Retry-After`. Every response is validated with zod, and the files are
written all-or-nothing.

| Endpoint and parameters | Used for |
|---|---|
| `/coins/{id}/market_chart/range?vs_currency=ngn&from&to&interval=daily` | Daily NGN history for `usd-coin`, `pax-gold`, `tether-gold` and `solana`: the backtest input. One call per coin over the full range |
| `/simple/price?ids&vs_currencies=ngn,usd&include_last_updated_at=true` | Current prices. A pot instalment is priced in token units at this price |
| `/exchange_rates` | CoinGecko's USD→NGN rate, the reference for the cash-out rate override |
| `/coins/categories/list`, `/coins/markets?vs_currency=usd&category=tokenized-gold&per_page=250` | Every tokenized-gold coin CoinGecko tracks |
| `/coins/list?include_platform=true`, `/coins/{id}` | Platform data: each coin's Solana mint address and decimals. Mints come only from here, never from a symbol |
| `/onchain/networks/solana/tokens/{mint}` | Cross-check that the onchain token maps back to the same CoinGecko coin |
| `/onchain/networks/solana/tokens/{mint}/pools?include=base_token,quote_token,dex` | The pools for each verified mint |
| `/onchain/networks/solana/pools/multi/{addresses}?include=base_token,quote_token,dex&include_composition=true` | Per-side pool balances. Only the USDC side counts as exit depth |

`verify:cg` also uses `/ping`, `/simple/supported_vs_currencies` and `/onchain/search/pools`. `audit:spotcheck` uses
`/coins/{id}/history`. Both run only by hand, through
[verify.yml](.github/workflows/verify.yml).

**The browser reads only static JSON.** The workflow builds the site with the snapshot in `dist/data/` and deploys it
to GitHub Pages. The browser fetches `data/live/*.json` and `data/history/*.json` from the same site and validates
them with the same zod schemas. It makes no CoinGecko call.

**Freshness.** Every snapshot file records when it was made. The footer and the line under every chart show the
snapshot's age ("snapshot 12 min ago"), and the chart line also shows the latest NGN close. The MCP server refuses a
snapshot older than 48 hours.

**Refresh is best-effort.** The snapshot job is scheduled hourly, and it can also be started by hand from the Actions
tab. GitHub may run scheduled jobs later than that, so the page always shows the real age of the snapshot it is
serving. The NGN history is daily data, so a late refresh does not change the backtest numbers; only the current prices
and pool depth are older.

**Attribution.** "Data provided by CoinGecko", linking to [coingecko.com/en/api](https://www.coingecko.com/en/api), is in
the footer of every page and once under each block of CoinGecko data: the Landing dashboard and exit hub, History Lab,
Plan, Exit, Method and Pot pages. It is text only. Every snapshot file has an `attribution` field, and every MCP result
carries a CoinGecko attribution line.

## How Solana is used

Everything runs in the browser against public RPCs. There is **no backend and no custom Solana program**.

* **Wallet.** Phantom, or any wallet that supports Wallet Standard, is found through Wallet Standard discovery. No
  adapter library is used. The address is shown truncated, never logged and not stored.
* **Balances by verified mint.** SOL plus every verified mint, from both the Token and Token-2022 programs, matched by
  mint address only. On mainnet the mints come from the CoinGecko snapshot. On devnet the only token is Circle's
  devnet USDC ([docs/devnet-mints.md](docs/devnet-mints.md)). A token that copies a symbol is never counted.
* **Pots (devnet).** A pot is a saved USDC or SOL plan, a pot address and a random 32-byte reference key made in the
  browser. The pot address is the connected wallet by default, or an address you enter and confirm. The plan is
  written as canonical JSON and hashed with **sha-256**; the Pot page shows the hash and recomputes it.
* **One transaction per instalment.** A SOL transfer or an SPL `TransferChecked` to the pot address, with the
  reference key attached as a read-only account, plus a Memo `ilepot:v1:<16 hex of plan hash>:<n>`. You either sign
  it in the wallet, and IléPot sends it through its own devnet RPC, or pay a **Solana Pay** transfer request (link and
  QR) with the same reference and memo.
* **The verifier** ([src/lib/verify.ts](src/lib/verify.ts)) is a pure function, unit-tested. The Pot page fetches
  every transaction that touched the reference key and counts one only if:
  * it was not already checked (each signature at most once);
  * it is on the pot's cluster (by genesis hash);
  * it succeeded on-chain;
  * it includes the pot's reference key;
  * it carries exactly one IléPot memo, for this plan's hash, naming an instalment the plan has;
  * it pays the pot address (not another recipient) in the plan's mint, or SOL;
  * it pays at least the instalment (an underpayment shows the exact shortfall);
  * that instalment is not already funded by an earlier transaction.

  Every other transaction is listed as not counted, with the reason.
* **Exit Check live quotes.** Next to the pool-reserve estimate, Exit Check can ask Jupiter's keyless quote API
  (`lite-api.jup.ag/swap/v1/quote`) for a live mainnet quote into USDC. Nothing is signed. Each figure is labelled with
  its source.
* **Public RPCs only.** Devnet uses `api.devnet.solana.com`. Solana's public mainnet RPC refuses requests from web
  pages, so the live site reads mainnet through PublicNode's keyless public RPC, set as a repository variable. Keyed
  RPC URLs are refused, and each cluster's genesis hash is checked before anything is shown.

The proof: [docs/devnet-proof.md](docs/devnet-proof.md) records seven real devnet transactions sent through the same
builder and verifier. They are a correct instalment, an underpayment, a wrong recipient, a wrong mint, a failed
transaction, an SPL-token instalment, and wrong-cluster and replay checks. Each was accepted or rejected as expected.
How each CoinGecko capability was checked: [docs/verification.md](docs/verification.md).

## Built during the hackathon (1 Dec onwards)

The whole project was built from 1 Dec 2026 onwards. The repository's history starts with its first commit on
7 Dec 2026. The dates below are when each part first appears in git, taken from `git log`:

| Date | Part | Commits |
|---|---|---|
| 7 Dec | Engine and data layer: the coverage backtest, plan solver, exit depth and cash-out rate in `src/engine`, CoinGecko NGN snapshots validated with zod, CI, and the hourly snapshot and GitHub Pages deploy | "IléPot engine and data layer", then the single-call NGN history fix, gap-aware independence and spot-checks against CoinGecko's `/history` |
| 7 Dec | Planner interface: landing, bill, history, plan, pot, exit and method pages | "monochrome planner interface" |
| 7 Dec | Solana: wallet connect, verified balances, devnet pots, the pure verifier, live Jupiter quotes | "devnet pots with on-chain verification" |
| 7 Dec | Devnet proof: seven real devnet transactions through the same builder and verifier | "devnet e2e" commits, then "devnet proof" |
| 8 Dec | Polish: favicons and social card, the two motion tiers, loading states, wallet network steps, browser checks in CI | "Favicon set", "Motion: full and soft tiers", "Browser checks in CI" |
| 8 Dec | Exit hub: the log-scaled ring with detail cards | "Exit hub", "Browser checks for the exit hub" |
| 8 Dec | MCP server: six read-only tools, tested in CI | "MCP server", "MCP tests on a committed fixture snapshot" |
| 7–8 Dec | Docs: the audit report and its later sections, verification report, devnet proof, MCP guide, this README, `.env.example`, LICENSE and the screenshots | "docs:" and "README" commits |

## More

* [docs/audit.md](docs/audit.md): the audit, with every check and the defects it found.
* [docs/mcp.md](docs/mcp.md): the MCP server, with real outputs.
* **CI** ([ci.yml](.github/workflows/ci.yml), every push): typecheck, tests, build, the MCP server's build and tests,
  browser checks, a secret scan, and gitleaks over the full history.
* **Data caveats.**
  * NGN prices are CoinGecko's conversion and can differ from bank or P2P rates; the cash-out rate override shows the
    gap.
  * Windows before the 14 June 2023 naira float are flagged as a separate regime.
  * Overlapping start dates are not independent outcomes, so the number of independent years is shown alongside them.
  * Fees, spreads and taxes are not modelled.
  * Exit depth is an estimate from snapshot reserves.

  See the Method page and [docs/verification.md](docs/verification.md).

## License

[MIT](LICENSE).
