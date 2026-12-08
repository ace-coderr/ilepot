import { NAIRA_FLOAT_DATE } from '../engine/backtest';
import type { HistoryFile } from '../data/schemas';
import { historyYearsRange } from './derive';
import { formatDate, formatYears } from './format';
import { DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE } from './scenario';

/*
 * The plain-language method and known limits, shared by the Method page and
 * the MCP server's explain_limits tool, so both say exactly the same thing.
 * Text uses the inline Markdown subset of lib/markdown.ts (`code`, **bold**,
 * [link](https://…) and app routes as [text](#/route)).
 */

export interface MethodBlock {
  kind: 'p' | 'ol' | 'ul';
  /** One string for a paragraph, one per item for a list. */
  items: string[];
}

export interface MethodSection {
  id: 'how' | 'plan' | 'exit' | 'funding' | 'limits';
  title: string;
  blocks: MethodBlock[];
}

export interface MethodContext {
  /** History span of this snapshot, e.g. "6.1 to 8.1 years" ("A few years" when not loaded). */
  span: string;
}

/** "6.1 to 8.1 years" of continuous NGN history across the loaded files ("A few years" when none are loaded). */
export function historySpanText(files: ReadonlyArray<Pick<HistoryFile, 'points' | 'latestDate'> | undefined>): string {
  const range = historyYearsRange(files);
  if (!range) return 'A few years';
  return formatYears(range.min) === formatYears(range.max) ? `${formatYears(range.max)} years` : `${formatYears(range.min)} to ${formatYears(range.max)} years`;
}

export function methodSections({ span }: MethodContext): MethodSection[] {
  return [
    {
      id: 'how',
      title: 'How the backtest works',
      blocks: [
        {
          kind: 'ol',
          items: [
            'Each asset’s price comes from CoinGecko’s daily NGN closes at 00:00 UTC (`market_chart/range`, `vs_currency=ngn`).',
            'For every start date in the history (one per day), the plan buys the asset with the monthly naira amount on the start date and every month after, for the number of months in the plan. A price is taken from the latest close on or before each date, and never older than a few days.',
            'On the due date the holdings are valued in naira at that day’s close and compared with the bill, grown by the yearly increase you set.',
            '**Cover rate** is the share of start dates whose end value reached the bill. The **worst shortfall**, the **10th percentile** and **median** end values describe the spread.',
            'Neighbouring start dates share almost all their prices, so their results are not independent. **Independent years** counts the calendar span of history the windows actually cover, merged across data gaps; **independent windows** is how many non-overlapping plans fit in it.',
            `Windows starting before the naira float on ${formatDate(NAIRA_FLOAT_DATE)} are summarised separately (the regime flag), because the official rate then was managed and far from the market rate.`,
            `By default start dates begin on ${formatDate(DEFAULT_HISTORY_START)}. NGN data before ${formatDate(SINGLE_SOURCE_BEFORE)} exists in only one CoinGecko endpoint, so it is opt-in and marked single-source.`,
          ],
        },
      ],
    },
    {
      id: 'plan',
      title: 'How the plan is solved',
      blocks: [
        {
          kind: 'p',
          items: [
            'Because the end value of a monthly plan scales linearly with the monthly amount, the engine computes, once per start date, what ₦1 a month would grow to. It then bisects for the smallest whole-naira monthly amount at which at least 90% of start dates cover the bill. Naira cash is exact: the target divided by the number of months.',
          ],
        },
        {
          kind: 'p',
          items: [
            'Gold is backtested with a price proxy. Only PAXG and XAUT have long NGN histories on CoinGecko, so XAUt0 uses XAUT’s history and every other Solana gold mint uses PAXG’s. The token actually held can trade away from its proxy.',
          ],
        },
      ],
    },
    {
      id: 'exit',
      title: 'How exit depth is estimated',
      blocks: [
        {
          kind: 'p',
          items: [
            'Solana mints are taken only from CoinGecko’s platform data and cross-checked with CoinGecko’s onchain (GeckoTerminal) token records, because many unrelated Solana tokens reuse gold symbols. For each verified mint, IléPot reads its pools and keeps only the USDC side of pools paired with USDC: that is all a seller can be paid from.',
          ],
        },
        {
          kind: 'p',
          items: [
            'Slippage is estimated by treating the summed USDC-side reserves as one constant-product pool. It is labelled as an estimate everywhere. Concentrated-liquidity (CLMM) pools are flagged, since the model is rougher for them. Depth held almost entirely by one provider, such as DGLD’s, is flagged as issuer-managed.',
          ],
        },
      ],
    },
    {
      id: 'funding',
      title: 'How funding is verified',
      blocks: [
        {
          kind: 'p',
          items: [
            'A pot is a saved USDC or SOL plan, an address it is paid into, and a random reference key made in your browser. There is no backend and no custom Solana program. Funding runs on **devnet, with test funds that have no value**; mainnet is read-only in this build (balances and exit checks), and mainnet funding is switched off.',
          ],
        },
        {
          kind: 'ol',
          items: [
            '**Commitment.** When you save a plan as a pot, IléPot writes the plan as canonical JSON (bill, due date, asset, mint, monthly amount, the token amount per instalment, the schedule, the engine version and the snapshot time) and takes its sha-256 hash. The Pot page shows the hash and recomputes it from the stored plan.',
            '**Each instalment is one transaction:** a transfer of the instalment amount to the pot address, with the pot’s reference key attached as a read-only account, plus a memo `ilepot:v1:<first 16 hex of the hash>:<n>`. You can sign it with a browser wallet, or pay a Solana Pay request (link or QR) that carries the same reference and memo.',
            '**Progress comes from the chain only.** IléPot asks a public RPC for every signature that touched the reference key, fetches each transaction, and counts it only if all of these hold: it is on the pot’s cluster (checked by genesis hash), it succeeded, it pays the right mint (or SOL) to the pot address, the amount is at least the instalment, its memo carries this plan’s hash prefix, the reference key is present, and the signature has not been counted already. Anything else is listed as not counted, with the reason. Underpayments are shown with the exact shortfall, never rounded away.',
            '**Balances** are read by mint address only: SOL plus the verified mints from the snapshot on mainnet, and Circle’s devnet USDC on devnet, across both token programs. A token that copies a symbol is never counted.',
          ],
        },
        {
          kind: 'p',
          items: [
            '**What the memo proves, and what it doesn’t.** The memo and hash prove which plan a payment was made against: anyone can recompute the hash from the plan and match it to the memo on-chain. They do not prove custody. The pot address belongs to whoever holds its key, who can move the funds at any time; when the pot is your own wallet, an instalment is a transfer to yourself and the funds are not set apart (IléPot marks these as self-transfers). Anyone can also send a payment that mentions your reference; the checks above decide whether it counts.',
          ],
        },
        {
          kind: 'p',
          items: [
            'A Solana Pay link carries no network. Set your wallet app to devnet before scanning a devnet request. Transactions signed in a browser wallet are built on a devnet blockhash and sent through IléPot’s devnet RPC, so they cannot land on mainnet.',
          ],
        },
      ],
    },
    {
      id: 'limits',
      title: 'Known limits',
      blocks: [
        {
          kind: 'ul',
          items: [
            `**Short history.** ${span} of NGN data (this snapshot) hold only a few independent outcomes for a multi-year plan. A high cover rate on few independent windows is weak evidence.`,
            '**No costs.** Fees, spreads, slippage on each monthly buy, taxes and interest on naira savings are not modelled.',
            '**One rate.** All naira values use CoinGecko’s conversion. What you receive when cashing out can differ; the [Exit](#/exit) page lets you set your own rate.',
            '**Gold proxy.** Gold is priced by PAXG or XAUT history, not by the Solana token you would hold.',
            '**Depth is a snapshot.** Pool reserves change by the minute. The slippage figure is an estimate, not a quote, and pools can be emptied before your due date.',
            '**Issuer relationships are inferred.** “Issuer-managed” is IléPot’s reading of how concentrated the depth is; it was not confirmed with the issuer.',
            '**Daily closes.** Prices are 00:00 UTC closes; intraday moves are not seen.',
            '**Not advice.** IléPot shows what history says. It does not know your situation and does not hold funds.',
            '**Pots are local and on devnet.** A pot’s plan and reference key live in this browser; clearing site data loses the reference (payments stay on-chain). Devnet tokens have no value, the public RPCs can rate-limit or be unreachable, and the plan commitment proves the agreed plan, not custody.',
          ],
        },
      ],
    },
  ];
}
