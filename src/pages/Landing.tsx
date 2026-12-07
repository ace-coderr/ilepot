import { lazy, Suspense, useCallback, useMemo } from 'react';
import { Link } from 'react-router';
import { m } from 'motion/react';
import { EXAMPLE } from '../app/bills';
import { useSnapshot } from '../app/data';
import { Card, CountUp, EASE, Reveal, useMotionPref } from '../app/motion';
import { evenSplit, useBacktest } from '../app/useScenario';
import { IconArrow, IconPlus } from '../components/Icons';
import { IllusBill, IllusFund, IllusPlan } from '../components/Illustrations';
import { Marquee, Statement } from '../components/Statement';
import { NAIRA_FLOAT_DATE } from '../engine';
import { continuousStart, goldMints, historyYears, historyYearsRange, rankGoldByDepth, totalGoldUsdcDepth } from '../lib/derive';
import { formatDate, formatMonth, formatNgn, formatPct, formatUsd, formatYears } from '../lib/format';
import { DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE, type MarketAsset } from '../lib/scenario';

const ExampleDashboard = lazy(() => import('../visuals/ExampleDashboard'));
const ExitHub = lazy(() => import('../visuals/ExitHub'));

const ASSET_SHORT: Record<MarketAsset, string> = { 'usd-coin': 'USDC', 'pax-gold': 'PAXG', 'tether-gold': 'XAUT', solana: 'SOL' };

function Hero() {
  const { reduced } = useMotionPref();
  const rise = (i: number) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 28 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.8, ease: EASE, delay: 0.08 * i },
        };
  const tiles = [
    { label: '₦', style: { left: '6%', top: '18%' }, d: 0 },
    { label: 'USDC', style: { right: '7%', top: '12%' }, d: 1.2 },
    { label: 'Au', style: { left: '11%', bottom: '10%' }, d: 2.1 },
    { label: 'SOL', style: { right: '10%', bottom: '16%' }, d: 0.7 },
  ];
  return (
    <section className="hero container" aria-labelledby="hero-title">
      <div className="hero-tiles" aria-hidden="true">
        {tiles.map((t) => (
          <m.div
            key={t.label}
            className="card hero-tile"
            style={t.style}
            initial={reduced ? false : { opacity: 0, scale: 0.9 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: [0, -12, 0] }}
            transition={
              reduced
                ? { duration: 0 }
                : {
                    opacity: { duration: 1, delay: 0.4 + t.d * 0.1 },
                    scale: { duration: 1, delay: 0.4 + t.d * 0.1 },
                    y: { duration: 7 + t.d, repeat: Infinity, ease: 'easeInOut', delay: t.d },
                  }
            }
          >
            <span style={{ fontSize: t.label.length > 2 ? '0.95rem' : '1.6rem' }}>{t.label}</span>
          </m.div>
        ))}
      </div>
      <div className="hero-inner">
        <m.span className="pill" {...rise(0)}>
          <span className="dot" aria-hidden="true" />
          Naira bills, tested on real history
        </m.span>
        <m.h1 id="hero-title" className="h-display" style={{ maxWidth: '14ch' }} {...rise(1)}>
          Plan the naira bill before it lands.
        </m.h1>
        <m.p className="lede" {...rise(2)}>
          Enter rent or school fees and a due date. IléPot replays every start date in real NGN price history to show
          how often saving monthly in cash, USDC, gold or SOL would have covered it.
        </m.p>
        <m.div className="row" style={{ justifyContent: 'center' }} {...rise(3)}>
          <Link to="/bill" className="btn btn-primary">
            Plan a bill <IconArrow size={18} />
          </Link>
          <Link to="/method" className="btn">
            See the method
          </Link>
        </m.div>
      </div>
    </section>
  );
}

function VisualFallback({ height }: { height: number }) {
  return (
    <div className="card loading" style={{ minHeight: height }} role="status">
      Loading…
    </div>
  );
}

function Stats() {
  const snap = useSnapshot();
  const monthly = evenSplit(EXAMPLE.amountNgn, EXAMPLE.months);
  const { outcome } = useBacktest({ asset: 'usd-coin', months: EXAMPLE.months, billNgn: EXAMPLE.amountNgn, escalation: EXAMPLE.escalation, monthlyNgn: monthly });
  const years = useMemo(
    () =>
      (Object.entries(snap.history) as Array<[MarketAsset, NonNullable<(typeof snap.history)[MarketAsset]>]>)
        .map(([id, h]) => ({ id, years: historyYears(h), from: continuousStart(h.points) }))
        .sort((a, b) => b.years - a.years),
    [snap.history],
  );
  const golds = snap.mints ? goldMints(snap.mints) : [];
  const ranked = rankGoldByDepth(snap.depths);
  const goldDepth = totalGoldUsdcDepth(snap.depths);
  const coverRate = outcome?.kind === 'market' ? outcome.result.all?.coverRate ?? null : null;
  const fmtYears = useCallback((n: number) => formatYears(n), []);
  const fmtInt = useCallback((n: number) => String(Math.round(n)), []);
  const fmtUsd = useCallback((n: number) => formatUsd(n, { compact: true }), []);
  const fmtPct = useCallback((n: number) => formatPct(n), []);

  if (snap.loading) return <div className="loading">Loading snapshot…</div>;
  const cards = [
    years[0] && {
      key: 'years',
      label: `Years of continuous NGN history (${ASSET_SHORT[years[0].id]})`,
      value: <CountUp value={years[0].years} format={fmtYears} />,
      sub: `${years.map((y) => `${ASSET_SHORT[y.id]} ${formatYears(y.years)}`).join(' · ')}${years.some((y) => y.from !== null && y.from < SINGLE_SOURCE_BEFORE) ? `. Includes single-source NGN data before ${formatDate(SINGLE_SOURCE_BEFORE)}.` : ''}`,
      source: 'data/history',
    },
    snap.mints && {
      key: 'mints',
      label: 'Verified Solana gold mints',
      value: <CountUp value={golds.length} format={fmtInt} />,
      sub: golds.map((g) => g.symbol).join(' · '),
      source: 'data/live/mints.json',
    },
    snap.pools && {
      key: 'depth',
      label: 'USDC-side exit depth, all gold mints',
      value: <CountUp value={goldDepth} format={fmtUsd} />,
      sub: ranked[0] ? `Deepest: ${ranked[0].symbol} ${formatUsd(ranked[0].usdcDepthUsd, { compact: true })}${ranked[0].issuerManaged ? ' (issuer-managed)' : ''}` : '',
      source: 'data/live/pools.json',
    },
    coverRate !== null && {
      key: 'cover',
      label: 'Example plan cover rate',
      value: <CountUp value={coverRate} format={fmtPct} />,
      sub: `${formatNgn(EXAMPLE.amountNgn, { compact: true })} over ${EXAMPLE.months} months in USDC, ${formatNgn(monthly)}/mo, starts since ${formatMonth(DEFAULT_HISTORY_START)}`,
      source: 'engine on data/history',
    },
  ].filter(Boolean) as Array<{ key: string; label: string; value: React.ReactNode; sub: string; source: string }>;

  return (
    <div className="grid-4">
      {cards.map((c, i) => (
        <Reveal key={c.key} delay={i * 0.06}>
          <Card className="card-pad stack" style={{ gap: 14, height: '100%' }}>
            <span className="small muted">{c.label}</span>
            <span className="stat-value">{c.value}</span>
            <span className="tiny faint">{c.sub}</span>
            <span className="tiny faint mono" style={{ marginTop: 'auto' }}>
              source: {c.source}
            </span>
          </Card>
        </Reveal>
      ))}
    </div>
  );
}

function Faq() {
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
          in a single pool{dgldTop ? ` on ${dgldTop.dexId}` : ''}. Depth that concentrated reflects one liquidity provider,
          most likely the issuer’s own market making, not a spread of independent buyers. A single provider can withdraw
          it at any time, so IléPot flags it and does not suggest DGLD on depth alone.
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

export default function Landing() {
  const marquee = [
    { label: 'CoinGecko API', sub: 'NGN history' },
    { label: 'CoinGecko onchain', sub: 'pool depth' },
    { label: 'Solana', sub: 'network' },
    { label: 'USDC', sub: 'usd-coin' },
    { label: 'PAXG', sub: 'pax-gold' },
    { label: 'XAUt0', sub: 'tether-gold-tokens' },
    { label: 'DGLD', sub: 'issuer-managed' },
    { label: 'SOL', sub: 'solana' },
  ];
  return (
    <div className="page">
      <Hero />

      <section className="container" aria-label="Example bill dashboard">
        <Reveal>
          <Suspense fallback={<VisualFallback height={520} />}>
            <ExampleDashboard />
          </Suspense>
        </Reveal>
      </section>

      <section className="section container" aria-label="Statement">
        <Statement text="Rent and school fees are dated naira liabilities. The amount is set in naira, the date does not move, and the landlord will not take SOL. A plan has to survive the naira path between today and that date." />
      </section>

      <Marquee items={marquee} />

      <section className="section container" aria-labelledby="steps-title">
        <div className="section-head">
          <span className="kicker">How it works</span>
          <h2 id="steps-title" className="h1">
            Bill, plan, fund.
          </h2>
        </div>
        <div className="grid-3">
          {[
            {
              n: '01',
              t: 'Bill',
              d: 'Enter the amount in naira, the due date and any yearly increase. It stays in your browser.',
              I: IllusBill,
              to: '/bill',
            },
            {
              n: '02',
              t: 'Plan',
              d: 'The solver finds the monthly amount that would have covered the bill from 90% of historical start dates, per asset.',
              I: IllusPlan,
              to: '/plan',
            },
            {
              n: '03',
              t: 'Fund',
              d: 'Save a USDC or SOL plan as a pot and fund it on Solana devnet (test funds). Progress is read from the chain.',
              I: IllusFund,
              to: '/pot',
            },
          ].map((s, i) => (
            <Reveal key={s.n} delay={i * 0.08}>
              <Card as="article" className="card-pad stack" style={{ height: '100%' }}>
                <s.I />
                <span className="kicker">{s.n}</span>
                <h3 className="h2">{s.t}</h3>
                <p className="muted" style={{ margin: 0 }}>
                  {s.d}
                </p>
                <Link to={s.to} className="link small touch" style={{ marginTop: 'auto', alignSelf: 'start' }}>
                  Open {s.t} <span className="sr-only">page</span>
                </Link>
              </Card>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="section container" aria-labelledby="stats-title" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <span className="kicker">From the snapshot</span>
          <h2 id="stats-title" className="h1">
            Real data, counted.
          </h2>
          <p className="lede">Every figure here is computed from the latest snapshot or by the engine. Nothing is typed in by hand.</p>
        </div>
        <Stats />
      </section>

      <section className="section container" aria-labelledby="hub-title" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <span className="kicker">Exit liquidity</span>
          <h2 id="hub-title" className="h1">
            Where a pot can be sold.
          </h2>
          <p className="lede">
            Each verified Solana mint, linked to USDC by the depth you could actually sell into. Heavier links are deeper.
            Hover to pause.
          </p>
        </div>
        <Reveal>
          <Suspense fallback={<VisualFallback height={480} />}>
            <ExitHub />
          </Suspense>
        </Reveal>
      </section>

      <section className="section container" aria-labelledby="faq-title" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <span className="kicker">Methods and risks</span>
          <h2 id="faq-title" className="h1">
            What the numbers mean.
          </h2>
        </div>
        <Faq />
      </section>
    </div>
  );
}
