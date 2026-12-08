import { useSnapshot } from '../app/data';
import { IconPlus } from '../components/Icons';
import { NAIRA_FLOAT_DATE } from '../engine';
import { historyYearsRange } from '../lib/derive';
import { formatDate, formatMonth, formatPct, formatUsd, formatYears } from '../lib/format';
import { DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE } from '../lib/scenario';

/** The landing page's methods-and-risks questions. Below the fold, so it is its own chunk. */
export default function Faq() {
  const snap = useSnapshot();
  const d = snap.depths;
  const xaut = d.find((x) => x.coinId === 'tether-gold-tokens');
  const dgld = d.find((x) => x.coinId === 'gold-token-sa-dgld-tokenized-gold');
  const range = historyYearsRange(Object.values(snap.history));
  const span = range ? (formatYears(range.min) === formatYears(range.max) ? `${formatYears(range.max)} years` : `${formatYears(range.min)} to ${formatYears(range.max)} years`) : 'A few years';
  const dgldTop = dgld?.pools.filter((p) => p.counterIsUsdc).sort((a, b) => b.usdcCounterUsd - a.usdcCounterUsd)[0];
  const items: Array<{ q: string; a: React.ReactNode }> = [
    {
      q: 'What does “cover rate” mean?',
      a: (
        <>
          IléPot replays your plan from every historical start date, one per day. For each start it saves the monthly
          amount on the same day each month, values the holdings in naira on the due date, and checks whether that
          reaches the bill (after any yearly increase you set). The cover rate is the share of start dates that made
          it. These windows overlap heavily, so IléPot also reports how many <em>independent</em> years of history they
          draw on, which is the honest sample size.
        </>
      ),
    },
    {
      q: `Why are windows before ${formatDate(NAIRA_FLOAT_DATE)} flagged?`,
      a: (
        <>
          On {formatDate(NAIRA_FLOAT_DATE)} the naira was floated. Before that, CoinGecko’s NGN prices follow a managed
          official rate that sat far from what people paid in the market. Results from windows that start before the
          float are summarised separately as a different regime, so they cannot quietly flatter or sink today’s plan.
        </>
      ),
    },
    {
      q: `Why is NGN data before ${formatDate(SINGLE_SOURCE_BEFORE)} called single-source?`,
      a: (
        <>
          CoinGecko’s per-date history endpoint has no NGN price before {formatDate(SINGLE_SOURCE_BEFORE)}. Earlier NGN
          values exist only in the range endpoint, so they cannot be cross-checked against a second CoinGecko source.
          Backtests start in {formatMonth(DEFAULT_HISTORY_START)} by default. The History Lab has a switch to include
          the earlier data, with a warning.
        </>
      ),
    },
    {
      q: 'Why does exit depth count the USDC side only?',
      a: (
        <>
          A pool’s headline liquidity adds both sides together, and one side can be almost empty. When you sell gold or
          SOL into USDC, you can only be paid from the USDC side.
          {xaut
            ? ` In this snapshot XAUt0’s pools report ${formatUsd(xaut.headlineUsd, { compact: true })} of headline liquidity but hold only ${formatUsd(xaut.usdcDepthUsd, { compact: true })} of USDC to sell into.`
            : ''}{' '}
          The estimate models those reserves as one constant-product pool and is labelled as an estimate, not a quote.
        </>
      ),
    },
    {
      q: 'Why is DGLD depth treated as issuer-managed?',
      a: dgld ? (
        <>
          {formatPct(dgld.topPoolShare)} of DGLD’s {formatUsd(dgld.usdcDepthUsd, { compact: true })} USDC-side depth sits
          in a single pool{dgldTop ? ` on ${dgldTop.dexId}` : ''}. Depth that concentrated rests on one liquidity provider
          rather than many independent ones (IléPot has not confirmed who it is). A single provider can withdraw it at any
          time, so IléPot flags it and does not suggest DGLD on depth alone.
        </>
      ) : (
        'DGLD is not in this snapshot.'
      ),
    },
    {
      q: 'Why does the gold backtest use a price proxy?',
      a: (
        <>
          Only PAXG and XAUT have long NGN price histories on CoinGecko. So the backtest prices gold with PAXG’s history
          (XAUT’s for XAUt0). The token you would actually hold on Solana may be a different mint: XAUt0, VNXAU, XAUM or
          DGLD, or a bridged version. Its price can drift from the proxy through premiums, discounts or bridge and
          issuer risk. The backtest measures gold’s naira path, not one Solana token’s.
        </>
      ),
    },
    {
      q: 'What can a backtest not tell you?',
      a: (
        <>
          The future. {span} of NGN history contain only a handful of independent outcomes for a multi-year
          plan. The engine ignores fees, spreads, slippage, taxes and interest on naira savings. It values everything at
          CoinGecko’s NGN rate, which can differ from what you get when cashing out (the Exit page lets you enter your own
          rate). Daily prices are 00:00 UTC closes. Use the result as evidence, not a promise.
        </>
      ),
    },
  ];
  return (
    <div className="faq">
      {items.map((it) => (
        <details key={it.q}>
          <summary>
            {it.q}
            <IconPlus size={18} />
          </summary>
          <div className="faq-body">{it.a}</div>
        </details>
      ))}
    </div>
  );
}
