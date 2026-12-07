# Audit

<!-- spotcheck:start -->
Generated 2026-12-07T10:20:40.066Z by `npm run audit:spotcheck` (90 CoinGecko requests).

Each case contributes ₦100,000 on the start date and every month after, and is valued on the due date.
“Engine” uses data/history (from `/coins/{id}/market_chart/range`). “By hand” re-prices every contribution
and the end value from CoinGecko’s separate `/coins/{id}/history?date=` endpoint (the 00:00 UTC data behind
CoinGecko’s historical-data pages) and sums units × end price. Tolerance 0.5%.

| Case | Window | Contributed | Engine end value | By-hand end value | Difference | Result |
|---|---|---|---|---|---|---|
| PAXG, 12 months (pre-float) | 2020-11-01 → 2021-11-01 | ₦1,200,000 | ₦1,218,200 | ₦1,218,200 | -0.000% | pass |
| USDC, 12 months (pre-float) | 2021-03-01 → 2022-03-01 | ₦1,200,000 | ₦1,225,270 | ₦1,225,270 | 0.000% | pass |
| SOL, 12 months | 2024-01-15 → 2025-01-15 | ₦1,200,000 | ₦1,703,211 | ₦1,703,211 | 0.000% | pass |
| XAUT, 12 months | 2024-03-10 → 2025-03-10 | ₦1,200,000 | ₦1,412,655 | ₦1,412,655 | 0.000% | pass |
| 50% USDC / 50% PAXG, 18 months | 2023-08-01 → 2025-02-01 | ₦1,800,000 | ₦2,805,510 | ₦2,805,510 | 0.000% | pass |

**All 5 spot-checks pass.**
<!-- spotcheck:end -->
