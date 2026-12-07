# CoinGecko API verification

Generated 2026-12-07T10:12:14.848Z by `npm run verify:cg` against `https://pro-api.coingecko.com/api/v3`.
The API key is read from `COINGECKO_API_KEY` and never written here.

Data by [CoinGecko API](https://www.coingecko.com/en/api).

## a. Reachability and NGN support

- `/ping`: OK (“(V3) To the Moon!”)
- `/simple/supported_vs_currencies` includes `ngn`: **yes** (63 currencies)

## b. NGN daily history (`/coins/{id}/market_chart/range`, `vs_currency=ngn`, `interval=daily`)

Requested from 2013-01-01 to 2026-12-07. “Single call” requests the whole range at once;
“chunked” requests consecutive 365-day ranges and merges them. If both agree, one call is enough.

| Coin id | Earliest daily point | Latest daily point | Daily points (single call) | Daily points (chunked) | Single-call raw points | One call enough? |
|---|---|---|---|---|---|---|
| `usd-coin` | 2018-10-04 | 2026-12-07 | 2987 | 2334 (14 calls) | 2987 | **no, chunk** |
| `pax-gold` | 2019-09-15 | 2026-12-07 | 2641 | 2245 (14 calls) | 2641 | **no, chunk** |
| `tether-gold` | 2020-01-25 | 2026-12-07 | 2509 | 2245 (14 calls) | 2509 | **no, chunk** |
| `solana` | 2020-04-10 | 2026-12-07 | 2433 | 2245 (14 calls) | 2433 | **no, chunk** |

**Finding:** at least one asset needs chunking; the snapshot must chunk (set `HISTORY_CHUNK_DAYS`).

## c. Solana mints from CoinGecko platform data

Gold candidates: every coin in CoinGecko category `tokenized-gold` (found: yes) plus `pax-gold`, `tether-gold`, `tether-gold-tokens`.
Each coin’s Solana address is taken from `platforms.solana` (`/coins/list?include_platform=true`, confirmed by `/coins/{id}`). Symbols are never used:
many unrelated Solana tokens reuse the PAXG / XAUT symbols. “GeckoTerminal agrees” means
`/onchain/networks/solana/tokens/{mint}` reports the same `coingecko_coin_id`.

Gold coins checked: 23. With a Solana address:

| CoinGecko id | Symbol | Name | Solana mint | Decimals | GeckoTerminal agrees |
|---|---|---|---|---|---|
| `gold-token-sa-dgld-tokenized-gold` | DGLD | Digital Gold | `dg1dmo6NZNagkwB6EAfUeaco6CFXFLRhb1KCrsqXTVz` | 9 | yes |
| `jp-gold-coin` | JPGC | JP Gold Coin | `JPGCPKWfGCEMRraSKhsCcn1qvs7qVaLjmq6ihveXn62` | 8 | yes |
| `matrixdock-gold` | XAUM | Matrixdock Gold | `5aLhp9VnUEKcsdtkfsf2DUgpJfomx7GmYVny24dHUZoB` | 9 | yes |
| `pax-gold` | PAXG | PAX Gold | `5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW` | 6 | yes |
| `tether-gold-tokens` | XAUT0 | Tether Gold Tokens | `AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P` | 6 | yes |
| `vnx-gold` | VNXAU | VNX Gold | `9TPL8droGJ7jThsq4momaoz6uhTcvX2SeMqipoPmNa8R` | 9 | yes |
| `usd-coin` | USDC | USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | 6 | yes |
| `wrapped-solana` | WSOL | Wrapped SOL | `So11111111111111111111111111111111111111112` | 9 | yes |

Gold coins in the category with **no** Solana address on CoinGecko: `bingold`, `comtech-gold`, `gdollar`, `gold-fgld-finest-tokenized-gold`, `gold-token`, `goldfish-gold`, `goldzip-gold`, `gram-gold`, `herculis-gold-coin`, `kinesis-gold`, `labs-on-gold`, `pleasing-gold`, `strato-goldst-tokenized-gold`, `streamex-gldy`, `tenbin-gold`, `tether-gold`, `token-teknoloji-a-s-ons-gold`.

Same-symbol tokens on Solana (GeckoTerminal pool search), showing why mints must come from CoinGecko ids:

- “PAXG”: 20 pools, 9 distinct base mints, 7 not CoinGecko-verified gold mints.
- “XAUT”: 20 pools, 10 distinct base mints, 8 not CoinGecko-verified gold mints.
- “XAUt0”: 20 pools, 4 distinct base mints, 2 not CoinGecko-verified gold mints.

## d. Pool depth on Solana (quote side)

Requested as specified: `/onchain/networks/solana/tokens/{mint}/pools?include=top_pools&include_composition=true`,
and `/onchain/networks/solana/tokens/{mint}?include=top_pools&include_composition=true`.

### DGLD (`gold-token-sa-dgld-tokenized-gold`, mint `dg1dmo6NZNagkwB6EAfUeaco6CFXFLRhb1KCrsqXTVz`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 7 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (7 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$1,949,891**. USDC-side sell depth: **$1,311,055**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| DGLD / USDC | hadron | unknown | $1,944,834 | USDC | 1,312,268.4752 | $1,310,104 | $1,310,104 |
| DGLD / USDC | hadron | unknown | $2,531 | USDC | 939.5485 | $951 | $951 |
| DGLD / USDC | hadron | unknown | $476 | USDC | 0.0001 | $0 | $0 |
| DGLD / PAXG | hadron | unknown | $769 | PAXG | 0.0954 | $381 | no |
| DGLD / PAXG | hadron | unknown | $750 | PAXG | 0.0962 | $370 | no |
| DGLD / PAXG | hadron | unknown | $531 | PAXG | 0.0854 | $323 | no |
| DGLD / USDC | manifest | unknown | $0 | USDC | 0 | $0 | $0 |


### JPGC (`jp-gold-coin`, mint `JPGCPKWfGCEMRraSKhsCcn1qvs7qVaLjmq6ihveXn62`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 0 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 0 top pools included, composition present: **no**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (0 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$0**. USDC-side sell depth: **$0**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|


### XAUM (`matrixdock-gold`, mint `5aLhp9VnUEKcsdtkfsf2DUgpJfomx7GmYVny24dHUZoB`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 2 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 1 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (2 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$134,105**. USDC-side sell depth: **$45,704**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| XAUM / USDC | raydium-clmm | true | $134,105 | USDC | 44,050.8436 | $45,704 | $45,704 |
| XAUM / SOL | raydium-clmm | true | $0.07 | SOL | 0.001 | $0.07 | no |


### PAXG (`pax-gold`, mint `5GgRAEmv8ZxF2PR5hY72Qs5x1bnQ6UK2RbTPoqJ3wSwW`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$339,135**. USDC-side sell depth: **$43,795**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| PAXG / USDC | zerofi | unknown | $103,463 | USDC | 42,640.9581 | $42,648 | $42,648 |
| PAXG / USDC | raydium-clmm | true | $4,834 | USDC | 813.9679 | $814 | $814 |
| PAXG / USDC | orca | true | $1,684 | USDC | 325.2997 | $333 | $333 |
| PAXG / XAUt0 | orca | true | $105,367 | XAUt0 | 10.6285 | $39,867 | no |
| PAXG / GLDx | orca | true | $41,312 | GLDx | 12.7739 | $4,416 | no |
| PAXG / XAUt0 | orca | true | $21,278 | XAUt0 | 0.435 | $1,637 | no |
| PAXG / VNXAU | orca | true | $19,023 | VNXAU | 69.8007 | $9,068 | no |
| PAXG / GLDx | orca | true | $15,930 | GLDx | 1.3064 | $7,399 | no |
| PAXG / XAUt0 | raydium-clmm | true | $7,100 | XAUt0 | 0.8701 | $3,292 | no |
| PAXG / GLDx | orca | true | $6,367 | GLDx | 5.0746 | $1,756 | no |

(10 more pools in data/live/pools.json)

### XAUT0 (`tether-gold-tokens`, mint `AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$1,544,874**. USDC-side sell depth: **$6,501**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| XAUt0 / USDC | orca | true | $16,778 | USDC | 6,340.2528 | $6,369 | $6,369 |
| XAUt0 / USDC | meteora | true | $6,317 | USDC | 132.6699 | $132 | $132 |
| XAUt0 / GLDx | raydium-clmm | true | $436,481 | GLDx | 147.3073 | $51,256 | no |
| XAUt0 / USDT | byreal | true | $328,804 | USDT | 21,304.1285 | $21,177 | no |
| XAUt0 / USDT | byreal | true | $181,521 | USDT | 15,622.1611 | $15,588 | no |
| XAUt0 / USDT | meteora | true | $158,627 | USDT | 78,411.9809 | $78,850 | no |
| XAUt0 / USDT | meteora-dlmm-pro | true | $157,008 | USDT | 79,771.6718 | $79,745 | no |
| PAXG / XAUt0 | orca | true | $105,367 | PAXG | 17.476 | $65,500 | no |
| GOLD / XAUt0 | meteora | true | $58,233 | GOLD | 4.0895 | $15,448 | no |
| XAUt0 / GLDx | raydium-clmm | true | $40,333 | GLDx | 51.467 | $18,531 | no |

(10 more pools in data/live/pools.json)

### VNXAU (`vnx-gold`, mint `9TPL8droGJ7jThsq4momaoz6uhTcvX2SeMqipoPmNa8R`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$14,943,007**. USDC-side sell depth: **$167,939**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| VNXAU / USDC 0.05% | raydium-clmm | true | $126,409 | USDC | 103,522.651 | $126,391 | $126,391 |
| VNXAU / USDC | raydium-clmm | true | $227,052 | USDC | 41,583.5056 | $41,547 | $41,547 |
| VNXAU / SOLOMON | orca | true | $14,354,701 | SOLOMON | 11,111 | $14,354,701 | no |
| VNXAU / VCHF | raydium-clmm | true | $98,080 | VCHF | 49,269.687 | $57,675 | no |
| VNXAU / VCHF | orca | true | $73,208 | VCHF | 32,694.6158 | $38,307 | no |
| PAXG / VNXAU | orca | true | $19,023 | PAXG | 2.5147 | $9,955 | no |
| VNXAU / SOL | orca | true | $18,967 | SOL | 147.2539 | $18,890 | no |
| VNXAU / XAUt0 | orca | true | $13,867 | XAUt0 | 2.1867 | $8,230 | no |
| QUICK / VNXAU | orca | true | $3,920 | QUICK | 500,001.6809 | $3,920 | no |
| VNXAU / cbBTC | raydium-clmm | true | $2,579 | cbBTC | 0.0218 | $2,579 | no |

(10 more pools in data/live/pools.json)

### WSOL (`wrapped-solana`, mint `So11111111111111111111111111111111111111112`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$11,749,713,681**. USDC-side sell depth: **$10,752,708**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| SOL / USDC | raydium | false | $9,914,503 | USDC | 4,957,485.2965 | $4,957,319 | $4,957,319 |
| SOL / USDC | orca | true | $14,755,210 | USDC | 3,049,645.3604 | $3,056,937 | $3,056,937 |
| SOL / USDC | meteora | true | $3,602,651 | USDC | 1,770,198.7655 | $1,772,992 | $1,772,992 |
| SOL / USDC | raydium-clmm | true | $4,897,154 | USDC | 962,974.8147 | $965,461 | $965,461 |
| MONERO / SOL | raydium-clmm | true | $1,994,585,724 | MONERO | 6,469,718.7157 | $1,994,397,303 | no |
| MONERO / SOL | raydium-clmm | true | $1,990,634,491 | MONERO | 6,469,710.7076 | $1,990,446,138 | no |
| MONERO / SOL | raydium-clmm | true | $1,934,548,230 | MONERO | 6,470,324.1262 | $1,934,548,230 | no |
| MONERO / SOL | raydium-clmm | true | $1,831,668,508 | MONERO | 6,469,640.0176 | $1,831,473,679 | no |
| Blip / SOL | raydium-clmm | true | $1,318,820,502 | Blip | 99,970,020,303.6625 | $1,318,820,501 | no |
| MONERO / SOL | raydium-clmm | true | $1,192,945,625 | MONERO | 3,500,326.1025 | $1,192,945,625 | no |

(10 more pools in data/live/pools.json)

### USDC (`usd-coin`, mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$45,477,956,413**. USDC-side sell depth: **$0**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| MONERO / USDC | raydium-clmm | true | $5,944,309,511 | MONERO | 20,999,302.994 | $5,944,302,392 | no |
| TAO / USDC | raydium-clmm | true | $5,105,984,496 | TAO | 20,998,995.4423 | $5,105,984,477 | no |
| TAO / USDC | raydium-clmm | true | $4,556,494,087 | TAO | 20,998,998.0549 | $4,556,494,069 | no |
| QNT / USDC | raydium-clmm | true | $4,344,395,688 | QNT | 20,998,662.1538 | $4,344,395,656 | no |
| MRVLX / USDC | raydium-clmm | true | $4,232,200,987 | MRVLX | 20,999,108.9575 | $4,232,200,970 | no |
| LTCCOIN / USDC | raydium-clmm | true | $3,378,735,967 | LTCCOIN | 99,949,695.3548 | $3,378,725,612 | no |
| BTW / USDC | raydium-clmm | true | $2,252,551,988 | BTW | 999,906,665.2306 | $2,252,543,953 | no |
| MINIMAX / USDC | raydium-clmm | true | $2,220,281,271 | MINIMAX | 99,499,542.8956 | $2,220,271,115 | no |
| MINIMAXB / USDC | raydium-clmm | true | $2,216,966,432 | MINIMAXB | 99,499,544.5016 | $2,216,956,224 | no |
| Solana / USDC | raydium-clmm | true | $1,563,679,575 | Solana | 20,997,765.6077 | $1,563,671,487 | no |

(10 more pools in data/live/pools.json)

## e. Keyless Jupiter quote from Node

- `https://lite-api.jup.ag/swap/v1/quote` (no key): HTTP 200, quote returned (1 SOL → 62.63 USDC, priceImpactPct 0)
- `https://api.jup.ag/swap/v1/quote` (no key): HTTP 200, quote returned (1 SOL → 62.63 USDC, priceImpactPct 0)

**Keyless Jupiter quote reachable from Node: YES.**
Sell depth in the engine still uses CoinGecko pool reserves (labelled as an estimate). A live Jupiter quote can be added later as a cross-check; it is not wired in yet.

_115 CoinGecko requests._
