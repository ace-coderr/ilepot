import { useCallback, useMemo } from 'react';
import { EXAMPLE } from '../app/bills';
import { useSnapshot } from '../app/data';
import { Card, CountUp, Reveal } from '../app/motion';
import { evenSplit, useBacktest } from '../app/useScenario';
import { continuousStart, goldMints, historyYears, rankGoldByDepth, totalGoldUsdcDepth } from '../lib/derive';
import { formatDate, formatMonth, formatNgn, formatPct, formatUsd, formatYears } from '../lib/format';
import { DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE, type MarketAsset } from '../lib/scenario';

const ASSET_SHORT: Record<MarketAsset, string> = { 'usd-coin': 'USDC', 'pax-gold': 'PAXG', 'tether-gold': 'XAUT', solana: 'SOL' };

export function StatsSkeleton() {
  return (
    <div className="grid-4" role="status">
      <span className="sr-only">Loading the snapshot figures</span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="sk" style={{ height: 212, borderRadius: 'var(--r-lg)' }} />
      ))}
    </div>
  );
}

/** "Real data, counted": figures computed from the snapshot and the engine. Below the fold, so its own chunk. */
export default function Stats() {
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

  if (snap.loading) return <StatsSkeleton />;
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
      sub: `${formatNgn(EXAMPLE.amountNgn, { compact: true })} over ${EXAMPLE.months} months in USDC, ${formatNgn(monthly)}/mo, start dates from ${formatMonth(DEFAULT_HISTORY_START)}`,
      source: 'engine on data/history',
    },
  ].filter(Boolean) as Array<{ key: string; label: string; value: React.ReactNode; sub: string; source: string }>;

  return (
    <div className="grid-4">
      {cards.map((c, i) => (
        <Reveal key={c.key} delay={i * 0.06}>
          <Card className="card-pad stack" style={{ gap: 14, height: '100%' }}>
            <span className="small muted stat-label">{c.label}</span>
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
