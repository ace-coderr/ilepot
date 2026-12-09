# CoinGecko API verification

Generated 2026-12-07T10:19:57.785Z by `npm run verify:cg` against `https://pro-api.coingecko.com/api/v3`.
The API key is read from `COINGECKO_API_KEY` and never written here.

[Data provided by CoinGecko](https://www.coingecko.com/en/api)

## a. Reachability and NGN support

- `/ping`: OK (“(V3) To the Moon!”)
- `/simple/supported_vs_currencies` includes `ngn`: **yes** (63 currencies)

## b. NGN daily history (`/coins/{id}/market_chart/range`, `vs_currency=ngn`, `interval=daily`)

Requested from 2013-01-01 to 2026-12-07. “Single call” requests the whole range at once;
“chunked” requests consecutive 365-day ranges and merges them. If both agree, one call is enough.

| Coin id | Single call: earliest | Single call: daily points | Single call: gaps > 3 days | Chunked: earliest | Chunked: daily points (calls) | Chunked: gaps > 3 days | Latest |
|---|---|---|---|---|---|---|---|
| `usd-coin` | 2018-10-04 | 2987 | 0 | 2018-10-04 | 2334 (14) | 1 | 2026-12-07 |
| `pax-gold` | 2019-09-15 | 2641 | 0 | 2020-10-15 | 2245 (14) | 0 | 2026-12-07 |
| `tether-gold` | 2020-01-25 | 2509 | 0 | 2020-10-15 | 2245 (14) | 0 | 2026-12-07 |
| `solana` | 2020-04-10 | 2433 | 0 | 2020-10-15 | 2245 (14) | 0 | 2026-12-07 |

- `usd-coin` chunked gaps: 2018-12-31 → 2020-10-15

**Finding:** one call returns the full, gap-free daily range for every asset and includes every day the chunked fetch returns. Chunking is not needed; the snapshot uses one call per asset (`HISTORY_CHUNK_DAYS = null`).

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
- “XAUT”: 20 pools, 11 distinct base mints, 9 not CoinGecko-verified gold mints.
- “XAUt0”: 20 pools, 4 distinct base mints, 2 not CoinGecko-verified gold mints.

## d. Pool depth on Solana (quote side)

Requested as specified: `/onchain/networks/solana/tokens/{mint}/pools?include=top_pools&include_composition=true`,
and `/onchain/networks/solana/tokens/{mint}?include=top_pools&include_composition=true`.

### DGLD (`gold-token-sa-dgld-tokenized-gold`, mint `dg1dmo6NZNagkwB6EAfUeaco6CFXFLRhb1KCrsqXTVz`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 7 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (7 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$1,950,201**. USDC-side sell depth: **$1,311,264**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| DGLD / USDC | hadron | unknown | $1,945,144 | USDC | 1,312,268.4752 | $1,310,313 | $1,310,313 |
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
- Headline `reserve_in_usd` total: **$344,333**. USDC-side sell depth: **$42,658**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| PAXG / USDC | zerofi | unknown | $103,489 | USDC | 41,498.062 | $41,507 | $41,507 |
| PAXG / USDC | raydium-clmm | true | $4,835 | USDC | 817.6442 | $819 | $819 |
| PAXG / USDC | orca | true | $1,684 | USDC | 325.2997 | $333 | $333 |
| PAXG / XAUt0 | orca | true | $106,262 | XAUt0 | 11.2938 | $42,408 | no |
| PAXG / GLDx | orca | true | $41,372 | GLDx | 14.3585 | $4,971 | no |
| PAXG / XAUt0 | orca | true | $21,278 | XAUt0 | 0.435 | $1,637 | no |
| PAXG / VNXAU | orca | true | $19,023 | VNXAU | 69.8007 | $9,068 | no |
| PAXG / GLDx | orca | true | $15,930 | GLDx | 1.3064 | $7,399 | no |
| PAXG / GLDx | orca | true | $10,583 | GLDx | 8.2164 | $2,846 | no |
| PAXG / XAUt0 | raydium-clmm | true | $7,100 | XAUt0 | 0.8701 | $3,292 | no |

(10 more pools in data/live/pools.json)

### XAUT0 (`tether-gold-tokens`, mint `AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$1,546,623**. USDC-side sell depth: **$6,516**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| XAUt0 / USDC | orca | true | $16,740 | USDC | 6,375.3904 | $6,384 | $6,384 |
| XAUt0 / USDC | meteora | true | $6,330 | USDC | 132.6699 | $133 | $133 |
| XAUt0 / GLDx | raydium-clmm | true | $436,481 | GLDx | 147.3073 | $51,256 | no |
| XAUt0 / USDT | byreal | true | $329,690 | USDT | 21,304.1285 | $21,234 | no |
| XAUt0 / USDT | byreal | true | $181,551 | USDT | 15,703.3804 | $15,711 | no |
| XAUt0 / USDT | meteora | true | $158,046 | USDT | 78,834.1915 | $78,969 | no |
| XAUt0 / USDT | meteora-dlmm-pro | true | $157,482 | USDT | 80,200.6804 | $80,371 | no |
| PAXG / XAUt0 | orca | true | $106,262 | PAXG | 17.0482 | $63,854 | no |
| GOLD / XAUt0 | meteora | true | $58,341 | GOLD | 4.0815 | $15,440 | no |
| XAUt0 / GLDx | raydium-clmm | true | $40,333 | GLDx | 51.467 | $18,531 | no |

(10 more pools in data/live/pools.json)

### VNXAU (`vnx-gold`, mint `9TPL8droGJ7jThsq4momaoz6uhTcvX2SeMqipoPmNa8R`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$14,943,643**. USDC-side sell depth: **$168,030**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| VNXAU / USDC 0.05% | raydium-clmm | true | $126,409 | USDC | 103,522.651 | $126,391 | $126,391 |
| VNXAU / USDC | raydium-clmm | true | $227,498 | USDC | 41,583.5788 | $41,639 | $41,639 |
| VNXAU / SOLOMON | orca | true | $14,354,701 | SOLOMON | 11,111 | $14,354,701 | no |
| VNXAU / VCHF | raydium-clmm | true | $98,080 | VCHF | 49,269.687 | $57,675 | no |
| VNXAU / VCHF | orca | true | $73,399 | VCHF | 32,694.6158 | $38,406 | no |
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
- Headline `reserve_in_usd` total: **$11,750,984,955**. USDC-side sell depth: **$10,728,651**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| SOL / USDC | raydium | false | $9,910,479 | USDC | 4,955,698.5675 | $4,954,780 | $4,954,780 |
| SOL / USDC | orca | true | $14,727,983 | USDC | 3,037,720.0792 | $3,041,180 | $3,041,180 |
| SOL / USDC | meteora | true | $3,599,832 | USDC | 1,766,741.0851 | $1,769,174 | $1,769,174 |
| SOL / USDC | raydium-clmm | true | $4,891,954 | USDC | 961,466.3519 | $963,517 | $963,517 |
| MONERO / SOL | raydium-clmm | true | $1,997,600,238 | MONERO | 6,469,718.7229 | $1,997,411,553 | no |
| MONERO / SOL | raydium-clmm | true | $1,990,634,491 | MONERO | 6,469,710.7076 | $1,990,446,138 | no |
| MONERO / SOL | raydium-clmm | true | $1,934,548,230 | MONERO | 6,470,324.1262 | $1,934,548,230 | no |
| MONERO / SOL | raydium-clmm | true | $1,830,122,300 | MONERO | 6,469,640.0176 | $1,829,927,636 | no |
| Blip / SOL | raydium-clmm | true | $1,318,820,502 | Blip | 99,970,020,303.6625 | $1,318,820,501 | no |
| MONERO / SOL | raydium-clmm | true | $1,192,945,625 | MONERO | 3,500,326.1025 | $1,192,945,625 | no |

(10 more pools in data/live/pools.json)

### USDC (`usd-coin`, mint `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`)

- `/tokens/{mint}/pools` with `include=top_pools&include_composition=true`: 20 pools, composition fields present: **no**.
- `/tokens/{mint}?include=top_pools&include_composition=true`: 3 top pools included, composition present: **yes**.
- Used by the snapshot: pool list from `/tokens/{mint}/pools` + composition from `/pools/multi/{addresses}?include_composition=true` (20 pools, 0 without composition).
- Headline `reserve_in_usd` total: **$45,470,660,159**. USDC-side sell depth: **$0**.

| Pool | DEX | Concentrated | reserve_in_usd (headline) | Counter token | Counter balance | Counter-side USD | Counts as USDC depth |
|---|---|---|---|---|---|---|---|
| MONERO / USDC | raydium-clmm | true | $5,939,291,607 | MONERO | 20,999,302.994 | $5,939,284,494 | no |
| TAO / USDC | raydium-clmm | true | $5,105,984,496 | TAO | 20,998,995.4423 | $5,105,984,477 | no |
| TAO / USDC | raydium-clmm | true | $4,556,494,087 | TAO | 20,998,998.0549 | $4,556,494,069 | no |
| QNT / USDC | raydium-clmm | true | $4,347,086,349 | QNT | 20,998,662.1538 | $4,347,086,317 | no |
| MRVLX / USDC | raydium-clmm | true | $4,232,391,535 | MRVLX | 20,999,108.9575 | $4,232,391,518 | no |
| LTCCOIN / USDC | raydium-clmm | true | $3,378,735,967 | LTCCOIN | 99,949,695.3548 | $3,378,725,612 | no |
| BTW / USDC | raydium-clmm | true | $2,253,240,737 | BTW | 999,906,665.2306 | $2,253,232,700 | no |
| MINIMAX / USDC | raydium-clmm | true | $2,220,281,271 | MINIMAX | 99,499,542.8956 | $2,220,271,115 | no |
| MINIMAXB / USDC | raydium-clmm | true | $2,216,966,432 | MINIMAXB | 99,499,544.5016 | $2,216,956,224 | no |
| Solana / USDC | raydium-clmm | true | $1,564,615,887 | Solana | 20,997,765.6077 | $1,564,607,794 | no |

(10 more pools in data/live/pools.json)

## e. Keyless Jupiter quote from Node

- `https://lite-api.jup.ag/swap/v1/quote` (no key): HTTP 200, quote returned (1 SOL → 62.65 USDC, priceImpactPct 0)
- `https://api.jup.ag/swap/v1/quote` (no key): HTTP 200, quote returned (1 SOL → 62.65 USDC, priceImpactPct 0)

**Keyless Jupiter quote reachable from Node: YES.**
Sell depth in the engine still uses CoinGecko pool reserves (labelled as an estimate). A live Jupiter quote can be added later as a cross-check; it is not wired in yet.

_115 CoinGecko requests._
