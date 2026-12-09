# IléPot MCP server

An [MCP](https://modelcontextprotocol.io) server that lets an AI agent run the same naira-bill analysis the site
runs: the same engine (`src/engine`), the same scenario defaults (`src/lib/scenario.ts`), the same snapshot files and
zod schemas (`src/data`), and the same pure verifier (`src/lib/verify.ts`) behind the same chain reader
(`src/solana/rpc.ts`). Nothing is re-implemented: the server imports those modules and is built from them.

* **Local, stdio only.** The server is a Node process your MCP client starts. It opens no port, and there is no
  hosted endpoint, backend or account.
* **Keyless.** It reads the public snapshot the site already serves. It needs no CoinGecko key and reads none: the
  key stays in the GitHub Actions secret that builds the snapshot.
* **Read-only.** Six tools, all marked read-only. Nothing is signed, sent or written to disk.
* **Separate from the website.** The server is built on its own into `mcp/dist`. The site's build never imports
  `mcp/`, and the landing page's first download is unchanged (see [audit.md](audit.md) §12).

## Setup from a clean clone

**Requires Node 22.22+ (22.x), 24.x or 26+: `^22.22.0 || ^24.0.0 || >=26.0.0`, the `engines` range in `package.json`. Node 23 and 25 are not supported.** The repo's `.nvmrc` pins Node 24, which CI uses.

```sh
git clone https://github.com/ace-coderr/ilepot.git
cd ilepot
nvm use
npm ci
npm run mcp:build
```

That builds `mcp/dist/server.js`. To check it by hand, `npm run mcp:start` starts it on stdio; it prints one status
line to stderr and then waits for an MCP client.

### Client configuration

Any MCP client that can start a stdio server takes an entry like this. Replace the path with the absolute path of
your clone:

```json
{
  "mcpServers": {
    "ilepot": {
      "command": "node",
      "args": ["/absolute/path/to/ilepot/mcp/dist/server.js"]
    }
  }
}
```

### Settings (optional)

| Variable | Default | Meaning |
|---|---|---|
| `ILEPOT_DATA_DIR` | not set | Read the snapshot from this local folder (it holds `live/` and `history/`, like the repo's `data/`). |
| `ILEPOT_DATA_URL` | `https://ace-coderr.github.io/ilepot/data/` | Read the snapshot from this https folder of a deployment. No credentials, query or fragment. |
| `ILEPOT_MAX_AGE_HOURS` | `48` | Refuse a snapshot older than this many hours (1 to 87,600). |

With neither data variable set, the server reads `data/` in the clone if `data/live/manifest.json` exists there
(after `npm run fetch:live`), and otherwise the deployed site's files. A clean clone has no `data/live`, so it reads
the deployed site.

## Where the data comes from, and what the server may reach

* **The snapshot**: `live/manifest.json`, `live/prices.json`, `live/mints.json`, `live/pools.json` and
  `history/{usd-coin,pax-gold,tether-gold,solana}.ngn.json`, validated with the site's own schemas
  (`src/data/schemas.ts`). Each file has a 20 s timeout (the site's own) and a 4 MiB limit. The snapshot time every result carries
  is the manifest's `generatedAt`, the same time the site shows. The snapshot is cached for 10 minutes.
* **Fixed hosts only**: the snapshot host, `api.devnet.solana.com` and `api.mainnet-beta.solana.com` (the public
  RPCs, for `verify_pot`), and `lite-api.jup.ag` (Jupiter's keyless quote API, for `exit_check` with `live_quote`).
  Every request goes through one guarded fetch (`mcp/src/net.ts`): https only, an allowlist of those hosts, no
  credentials, no redirects, a timeout, and a response size cap (4 MiB for the snapshot and the RPC, 256 KiB for a
  quote). No tool takes a URL as input.
* **Untrusted strings**: token symbols, ids and venue names from the snapshot, and route labels from Jupiter, are
  stripped of control and formatting characters and held to a strict character set and length before they go into
  a result. Anything else is replaced with `(unreadable)`. Token names are never output.

## What every result carries

Every successful result has a short readable summary (text) and a structured JSON result (`structuredContent`,
validated against the tool's output schema). Both carry:

* `Data provided by CoinGecko` with its link;
* the snapshot time and age, and the age limit;
* every caveat that applies: the regime flag, single-source data, overlapping windows, the short history, the gold
  price proxy, issuer-managed depth, concentrated liquidity, "an estimate, not a quote", and what the memo proves;
* the line *Backtests show what would have happened, not what will. Crypto assets, tokenized gold and the naira can
  all lose value. Not financial advice.*

Numbers in the structured result are the engine's, unrounded. The text rounds for reading but never rounds a
shortfall to zero, and shows rates to one decimal (so 89.9% never reads as 90%). Anything the server cannot answer
(bad input, a stale or missing snapshot, too little history, an unreachable RPC) comes back as an error result with
a reason and, once known, the snapshot time. It never comes back as a made-up number.

## Tools

Limits are the site's: a bill above ₦0 and at most ₦1 trillion, 1 to 120 months, a yearly increase from 0 to 100%,
and a sell size above $0 and at most $1 billion.

### `data_status`

No inputs. Returns the snapshot time and age, CoinGecko's USD→NGN rate, the NGN daily history of each asset (first
close, continuous-from date, latest close, number of closes, years), the verified Solana mints (role, symbol,
CoinGecko id, mint address, decimals, whether GeckoTerminal agrees), and the data-quality caveats: NGN data before
15 Oct 2020 is single-source, and windows starting before the 14 Jun 2023 naira float are flagged.

### `backtest_cover`

| Input | Type | Default | Notes |
|---|---|---|---|
| `bill_ngn` | number | required | The bill in naira at today's prices. |
| `months` | integer | required | Monthly contributions before the due date. |
| `asset` | `ngn-cash` \| `usd-coin` \| `pax-gold` \| `tether-gold` \| `solana` | required | Naira cash, USDC, gold (PAXG history), gold (XAUT history), SOL. |
| `escalation` | number | `0` | Yearly increase of the bill as a fraction (`0.1` = 10%). |
| `start_from` | `YYYY-MM-DD` | `2020-11-01` | First start date tested. Before 2020-10-15 needs `single_source`. |
| `single_source` | boolean | `false` | Use single-source NGN data from before 2020-10-15. With no `start_from`, uses all history. |
| `monthly_ngn` | number | even split | Naira saved each month. Default: the escalated bill split evenly, rounded up (the site's default). |

Returns the cover rate, worst shortfall (naira and share of the bill, and the window it came from), 10th-percentile
and median end values, independent years and non-overlapping windows, for all windows and split at the naira float
(the regime flag), plus skipped windows. For `ngn-cash`, the exact cash result instead.

### `solve_plan`

The bill inputs of `backtest_cover` (no `asset`: it solves every asset), plus:

| Input | Type | Default | Notes |
|---|---|---|---|
| `target_cover_rate` | number | `0.9` | Share of start dates that must cover the bill, 0.01 to 1. |
| `gold_mint` | mint address | engine's suggestion | Plan gold with this verified gold mint (by address only). |

Returns, side by side with the naira cash baseline, the smallest whole-naira monthly amount for USDC, gold (priced by
its PAXG or XAUT proxy) and SOL, the cover rate it achieved, and the backtest re-run at that amount (worst shortfall,
independent years and windows). It also returns the engine's gold-token suggestion (the deepest USDC-side market that
is not issuer-managed) and every verified gold mint ranked by USDC-side depth.

### `exit_check`

| Input | Type | Default | Notes |
|---|---|---|---|
| `token` | string | required | A verified mint address, or the symbol of a verified mint (only looked up in the verified list). |
| `sell_usd` | number | required | Sell size in US dollars. |
| `live_quote` | boolean | `false` | Also ask Jupiter's keyless quote API for a live route into USDC. |

Returns USDC-side depth, the number of USDC pools, the share of depth in the largest pool, the concentrated-liquidity
flag, the issuer-managed flag, each USDC pool's USDC side, and the engine's slippage estimate (`isEstimate: true`,
with its label). With `live_quote`, the quote is labelled with its source; if it fails, the result says why and the
estimate stands. Tokens are matched by mint address. A lookalike symbol, an unverified mint and USDC itself are
refused.

### `verify_pot`

| Input | Type | Default | Notes |
|---|---|---|---|
| `cluster` | `devnet` \| `mainnet` | `devnet` | Mainnet is read-only. Must match the plan. |
| `pot_address` | address | required | Where instalments are paid. |
| `reference` | address | required | The pot's reference key. |
| `plan` | object | required | The plan commitment as the Pot page shows it (the canonical JSON, parsed). |
| `expected_hash` | 64 hex | optional | The plan hash the Pot page shows. If given, the plan must hash to it. |

Recomputes the plan hash, checks that the plan's mint is the one an IléPot pot on that cluster uses (matched by
address), then reads every transaction that touched the reference key from the public RPC, one at a time with the
site's rate-limit retry (up to 200 transactions), and runs the site's verifier. Returns the funded instalments, each
counted contribution, every transaction not counted with the verifier's reason (an underpayment shows its exact
shortfall in base units), the schedule with funded and due flags, and what the memo proves and doesn't prove.

### `explain_limits`

| Input | Type | Default | Notes |
|---|---|---|---|
| `topic` | `all` \| `backtest` \| `plan` \| `exit` \| `funding` \| `limits` | `all` | |

Returns the Method page's own text (`src/lib/method-text.ts`, which the page renders): how the backtest works and
what it does not show, how the plan is solved, how exit depth is estimated, how funding is verified and what the memo
proves and doesn't prove, and the known limits.

## Three example questions, with real output

Captured on 8 Dec 2026 from the built server (`node mcp/dist/server.js`) reading the deployed site's snapshot
generated at 2026-12-08T15:15:11.539Z. Each block is the tool's text result, unedited. The structured results carry
the same figures unrounded.

### 1. "My rent is ₦1.5 million, due in 12 months, and it rises about 10% a year. What monthly amount would have covered it, in cash, USDC, gold or SOL?"

The agent calls `solve_plan` with `{"bill_ngn": 1500000, "months": 12, "escalation": 0.1}`:

```text
Monthly amount for 90.0% cover of a ₦1,500,000 bill over 12 months, rising 10.0% a year (₦1,650,000 on the due date), start dates from 2020-11-01:
- Naira cash: ₦137,501/mo (exact).
- USDC: ₦146,348/mo, covered 90.1% of 1,864 start dates; worst shortfall ₦91,667 (5.6%); 6 non-overlapping windows.
- Gold (VNXAU): ₦144,368/mo, covered 90.0% of 1,864 start dates; worst shortfall ₦284,891 (17.3%); 6 non-overlapping windows.
- SOL: ₦273,754/mo, covered 90.0% of 1,864 start dates; worst shortfall ₦903,880 (54.8%); 6 non-overlapping windows.
Gold token suggested by USDC-side depth: VNXAU (mint 9TPL8droGJ7jThsq4momaoz6uhTcvX2SeMqipoPmNa8R), $166,364 of USDC-side depth.

Caveats:
- 955 of 1864 windows start before the 2023-06-14 naira float. Windows starting before the 14 June 2023 naira float priced the naira at a managed official rate. They are reported separately and should not be read as evidence about the floating-rate regime.
- Start dates are one day apart, so neighbouring windows share almost all their prices: "windows" is not a sample size. independentWindows is the honest count of non-overlapping plans.
- Short history. 6.6 to 8.1 years of NGN data (this snapshot) hold only a few independent outcomes for a multi-year plan. A high cover rate on few independent windows is weak evidence.
- No costs. Fees, spreads, slippage on each monthly buy, taxes and interest on naira savings are not modelled.
- Priced with PAXG (pax-gold) NGN history, the longest gold series on CoinGecko.

Data provided by CoinGecko (https://www.coingecko.com/en/api) · snapshot 2026-12-08T15:15:11.539Z (2.7 h old)
Backtests show what would have happened, not what will. Crypto assets, tokenized gold and the naira can all lose value. Not financial advice.
```

Then `backtest_cover` with `{"bill_ngn": 1500000, "months": 12, "escalation": 0.1, "asset": "usd-coin"}` (the even
split, ₦137,501 a month) shows how often the cash amount alone would have been enough in USDC, and how differently
the two regimes behaved:

```text
USDC, ₦137,501 a month for 12 months against a bill of ₦1,650,000 on the due date, start dates from 2020-11-01 to 2025-12-08:
- Cover rate: 68.1% of 1,864 start dates (overlapping windows).
- Worst shortfall: ₦185,871 (11.3% of the bill), window starting 2025-02-19.
- End value, 10th percentile: ₦1,550,438; median: ₦1,704,571.
- Independent years: 6; non-overlapping windows: 6.
- Regime flag: 955 windows start before the 2023-06-14 naira float (cover rate 99.8%); after it: 34.9% of 909.
```

(Caveats, attribution and the disclaimer follow, as above.)

### 2. "If I hold PAXG on Solana, what would selling $5,000 of it into USDC cost?"

`exit_check` with `{"token": "PAXG", "sell_usd": 5000, "live_quote": true}`:

```text
Exit check: selling $5,000 of PAXG (mint 5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW, matched by symbol) into USDC on Solana.
- USDC-side depth: $40,116 across 4 USDC pools (of 20 in the snapshot); largest pool holds 97.1%.
- Concentrated liquidity (CLMM): yes. Issuer-managed: no.
- Estimated slippage (an estimate, not a quote): 11.08%, about $4,446 out.
- Live quote (Jupiter lite API (keyless), https://lite-api.jup.ag/swap/v1/quote): 4976.844415 USDC out, reported price impact 0.14%, route Whirlpool → Raydium CLMM → Whirlpool → Raydium CLMM.
Method: Estimate, not a quote. Treats the summed USDC-side reserves of the listed pools as one constant-product (x·y=k) pool with balanced sides. Concentrated-liquidity pools can be deeper near the current price or run out of range sooner; a real routed swap quote can differ.

Caveats:
- Includes concentrated-liquidity pools; the constant-product figure is an approximation for them.
- Pot exceeds 10% of USDC-side depth; impact is large and the estimate is rough.
- Depth is a snapshot. Pool reserves change by the minute. The slippage figure is an estimate, not a quote, and pools can be emptied before your due date.
- 97.1% of the USDC-side depth sits in one pool.

Data provided by CoinGecko (https://www.coingecko.com/en/api) · snapshot 2026-12-08T15:15:11.539Z (2.7 h old)
Backtests show what would have happened, not what will. Crypto assets, tokenized gold and the naira can all lose value. Not financial advice.
```

The pool-reserve estimate and the live route disagree by a wide margin here: the route reaches liquidity the
USDC-paired pools in the snapshot do not show. The result reports both, each with its label, rather than picking one.

### 3. "Is this devnet pot funded on schedule?"

`verify_pot` on the public devnet test pot from [devnet-proof.md](devnet-proof.md) (throwaway keys, test funds with
no value):

```json
{
  "pot_address": "AjSMUut3ZtFL6Ej78yX8E834k3yB6HXCa6KdK2QgrVum",
  "reference": "7gZTbz38nVmgkTNmNK2YDckrq8Ysdf6oouWFvwgNxvJg",
  "expected_hash": "5c9ef356c1d16aa9a478b88ac34ebb1fc61afcb12ce89042533b8b5bdc8eca6b",
  "plan": {
    "asset": "sol",
    "bill": { "amountNgn": 6000, "dueDate": "2027-02-07", "escalation": 0, "label": "devnet e2e bill" },
    "cluster": "devnet",
    "decimals": 9,
    "dueDate": "2027-02-07",
    "engineVersion": "ilepot-engine/1",
    "instalmentBaseUnits": "35053281",
    "mint": null,
    "monthlyNgn": 3000,
    "priceMicroNgnPerToken": "85584000000",
    "schedule": ["2026-12-07", "2027-01-07"],
    "snapshotGeneratedAt": "2026-12-07T10:21:51.342Z",
    "version": "ilepot-commitment/1"
  }
}
```

```text
Pot on devnet (read from https://api.devnet.solana.com): plan hash 5c9ef356c1d16aa9a478b88ac34ebb1fc61afcb12ce89042533b8b5bdc8eca6b (matches the expected hash).
- Funded 1 of 2 instalments of 0.035053281 SOL (instalment 1); 0.035053281 of 0.070106562 SOL scheduled.
- Next: instalment 2, dated 2027-01-07.
- Transactions checked: 5; not counted: 4.
  - 2uBohBT8pp4LuSzu…: Underpaid: received 0.035052281, the instalment is 0.035053281 (short 0.000001; exact 1000 lamports).
  - aMxYLwbgxMQnXftB…: Wrong recipient: the transfer does not go to the pot address.
  - 5cwMPgb8y7exewbW…: Wrong asset: paid mint 3C5XJYbPTZncHDPtmci7NCanjYAmk9ssBGpoAordoAff, the plan expects SOL.
  - 41H55nJu6nHrhywe…: Transaction failed on-chain ({"InstructionError":[2,{"Custom":1}]}).

Caveats:
- What the memo proves, and what it doesn’t. The memo and hash prove which plan a payment was made against: anyone can recompute the hash from the plan and match it to the memo on-chain. They do not prove custody. The pot address belongs to whoever holds its key, who can move the funds at any time; when the pot is your own wallet, an instalment is a transfer to yourself and the funds are not set apart (IléPot marks these as self-transfers). Anyone can also send a payment that mentions your reference; the checks above decide whether it counts.
- Devnet tokens have no value.

Data provided by CoinGecko (https://www.coingecko.com/en/api) · snapshot 2026-12-08T15:15:11.539Z (2.7 h old)
Backtests show what would have happened, not what will. Crypto assets, tokenized gold and the naira can all lose value. Not financial advice.
```

### Refusals look like this

`backtest_cover` with `months: 0`, and `exit_check` with the symbol `РAXG` (its first letter is Cyrillic):

```text
MCP error -32602: Input validation error: Invalid arguments for tool backtest_cover: Too small: expected number to be >=1 at months
```

```text
token must be a Solana mint address or a plain symbol (letters, digits and . + _ - only, up to 12 characters).
(snapshot 2026-12-08T15:15:11.539Z; Data provided by CoinGecko)
```

## Tests

`npm run mcp:test` (after `npm run mcp:build`; both run in CI on every push):

* **Tool tests** (`mcp/test/tools.test.ts`): each tool through the SDK client and server, on a committed fixture
  snapshot (`mcp/test/fixture`, so no `data/live` and no network), including invalid input, lookalike tokens,
  hostile token names, stale, future-dated, missing, oversized and invalid snapshot files, a rate-limited and an
  unreachable RPC (`verify_pot` runs on recorded real devnet transactions), and failed or oversized Jupiter replies.
* **Parity** (`mcp/test/parity.test.ts`): the same bills through the tools and through the engine directly give
  identical numbers, and match what the site showed on the same snapshot (the landing example bill: 68% cover at
  ₦100,000 a month, ₦106,435 a month for 90%, worst shortfall ₦135K (11%), 1,864 start dates, 6 independent years;
  the Plan page bill: ₦137,501, ₦146,348, ₦144,368 and ₦273,754 a month).
* **Protocol** (`mcp/test/protocol.test.ts`): starts the built server over stdio with the SDK's own client, lists
  the tools, calls each one and checks the structured output against its schema, including invalid input and an
  expired snapshot.
* **Guards** (`mcp/test/net.test.ts`): the host allowlist, size cap and timeout, the sanitiser, and the settings.
* **Live** (`mcp/test/live.test.ts`, opt-in, not in CI): `ILEPOT_MCP_LIVE=1 npm run mcp:test` runs the built
  server against the deployed snapshot, the real devnet RPC and Jupiter.
