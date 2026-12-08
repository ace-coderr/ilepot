import { lazy, Suspense } from 'react';
import { Link } from 'react-router';
import { m } from 'motion/react';
import { Card, EASE, Reveal, useMotionPref } from '../app/motion';
import { IconArrow } from '../components/Icons';
import { IllusBill, IllusFund, IllusPlan } from '../components/Illustrations';
import { Marquee, Statement } from '../components/Statement';

const ExampleDashboard = lazy(() => import('../visuals/ExampleDashboard'));
const ExitHub = lazy(() => import('../visuals/ExitHub'));
const NairaPath = lazy(() => import('../components/NairaPath'));
const Faq = lazy(() => import('../visuals/LandingFaq'));
const Stats = lazy(() => import('../visuals/LandingStats'));


function Hero() {
  const { soft } = useMotionPref();
  const rise = (i: number) => ({
    initial: { opacity: 0, y: soft ? 8 : 28 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: soft ? 0.5 : 0.8, ease: EASE, delay: (soft ? 0.05 : 0.08) * i },
  });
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
            initial={soft ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
            animate={soft ? { opacity: 1 } : { opacity: 1, scale: 1, y: [0, -12, 0] }}
            transition={
              soft
                ? { opacity: { duration: 0.6, delay: 0.2 + t.d * 0.05 } }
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
    <div className="sk" style={{ minHeight: height, borderRadius: 'var(--r-lg)' }} role="status">
      <span className="sr-only">Loading chart</span>
    </div>
  );
}

function StatsSkeleton() {
  return (
    <div className="grid-4" role="status">
      <span className="sr-only">Loading the snapshot figures</span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="sk" style={{ height: 212, borderRadius: 'var(--r-lg)' }} />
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

      <section className="section container statement-grid" aria-label="Why the naira path matters">
        <Statement text="Rent and school fees are fixed in naira and due on a fixed date, and the landlord will not take SOL. A plan has to survive the naira path between today and that date." />
        <Reveal>
          <Suspense fallback={<div className="naira-path-skeleton" aria-hidden="true" />}>
            <NairaPath />
          </Suspense>
        </Reveal>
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
              cta: 'Enter a bill',
            },
            {
              n: '02',
              t: 'Plan',
              d: 'The solver finds the monthly amount that would have covered the bill from 90% of historical start dates, per asset.',
              I: IllusPlan,
              to: '/plan',
              cta: 'See your plan',
            },
            {
              n: '03',
              t: 'Fund',
              d: 'Save a USDC or SOL plan as a pot and fund it on Solana devnet (test funds). Progress is read from the chain.',
              I: IllusFund,
              to: '/pot',
              cta: 'Open your pots',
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
                <Link to={s.to} className="link small touch step-link" style={{ marginTop: 'auto', alignSelf: 'start' }}>
                  {s.cta} <IconArrow size={15} />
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
        <Suspense fallback={<StatsSkeleton />}>
          <Stats />
        </Suspense>
      </section>

      <section className="section container" aria-labelledby="hub-title" style={{ paddingTop: 0 }}>
        <div className="section-head">
          <span className="kicker">Exit liquidity</span>
          <h2 id="hub-title" className="h1">
            Where a pot can be sold.
          </h2>
          <p className="lede">
            Each verified Solana mint, linked to USDC by the depth you could actually sell into. Heavier links are deeper.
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
        <Suspense fallback={<div className="faq faq-skeleton" aria-hidden="true" />}>
          <Faq />
        </Suspense>
      </section>
    </div>
  );
}
