import { useId, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useBills } from '../app/bills';
import { useSnapshot } from '../app/data';
import { Card, Reveal } from '../app/motion';
import { evenSplit, useBacktest } from '../app/useScenario';
import { ChartFoot, Legend, Notice } from '../components/chart-kit';
import { OutcomeBars, PriceLine } from '../components/charts';
import { NairaField, NumberField, Segmented, Switch } from '../components/fields';
import { Gauge } from '../components/Gauge';
import { IconAlert } from '../components/Icons';
import { NAIRA_FLOAT_DATE, escalatedTarget, quantile, type CoverageSummary } from '../engine';
import { MAX_MONTHS } from '../lib/bill';
import { formatDate, formatMonth, formatNgn, formatPct } from '../lib/format';
import { ASSETS, DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE, monthlyBars, trimSeries, type AssetKey, type MarketAsset } from '../lib/scenario';

const ASSET_OPTIONS: Array<{ value: AssetKey; label: string }> = [
  { value: 'ngn-cash', label: '₦ cash' },
  { value: 'usd-coin', label: 'USDC' },
  { value: 'pax-gold', label: 'Gold' },
  { value: 'tether-gold', label: 'XAUT' },
  { value: 'solana', label: 'SOL' },
];

function RegimeRow({ name, s }: { name: string; s: CoverageSummary | null }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td className="num">{s ? s.windows.toLocaleString('en-US') : '0'}</td>
      <td className="num">{s ? formatPct(s.coverRate) : 'n/a'}</td>
      <td className="num">{s ? `${s.worstRatio.toFixed(2)}×` : 'n/a'}</td>
      <td className="num">{s ? s.independentYears : 'n/a'}</td>
    </tr>
  );
}

export default function HistoryPage() {
  const { active, activeNote } = useBills();
  const snap = useSnapshot();
  const warnId = useId();
  const [asset, setAsset] = useState<AssetKey>('usd-coin');
  const [amount, setAmount] = useState<number | null>(active.amountNgn);
  const [months, setMonths] = useState<number | null>(active.months);
  const target = amount && amount > 0 && months && months >= 1 ? escalatedTarget(amount, months, active.escalation) : 0;
  const [monthlyOverride, setMonthlyOverride] = useState<number | null>(null);
  const [singleSource, setSingleSource] = useState(false);
  const monthly = monthlyOverride ?? evenSplit(target, months ?? 0);

  const monthsError =
    months === null || !Number.isInteger(months) ? 'Enter whole months.' : months < 1 ? 'Use at least 1 month.' : months > MAX_MONTHS ? `Use at most ${MAX_MONTHS} months.` : undefined;
  const amountError = amount === null ? 'Enter an amount.' : amount <= 0 ? 'Use an amount above ₦0.' : amount > 1e12 ? 'Use an amount under ₦1 trillion.' : undefined;

  const { outcome, pending } = useBacktest({
    asset,
    months: monthsError ? 0 : months!,
    billNgn: amountError ? 0 : amount!,
    escalation: active.escalation,
    monthlyNgn: monthly,
    includeSingleSource: singleSource,
  });

  const r = outcome?.kind === 'market' ? outcome.result : null;
  const s = r?.all ?? null;
  const p10 = useMemo(() => (r && r.windows.length ? quantile(r.windows.map((w) => w.ratio), 0.1) : null), [r]);
  const bars = useMemo(() => (r ? monthlyBars(r.windows) : []), [r]);
  const historyId = ASSETS[asset].historyId;
  const priceSeries = useMemo(() => {
    if (!historyId) return [];
    const raw = snap.series[historyId as MarketAsset] ?? [];
    return trimSeries(raw, singleSource ? null : DEFAULT_HISTORY_START);
  }, [historyId, snap.series, singleSource]);

  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">History Lab</span>
        <h1 className="h1">How would this plan have done?</h1>
        <p className="lede">
          The engine replays the plan from every daily start date in CoinGecko’s NGN history and checks each one against the
          bill. {active.isExample ? 'It starts from the example bill; ' : `It starts from your bill, “${active.label}”; `}
          change anything below.
        </p>
        {activeNote && <Notice kind="warn">{activeNote}</Notice>}
      </header>

      <div className="stack" style={{ gap: 24 }}>
        <Card as="section" className="card-pad" aria-label="Backtest inputs">
          <div className="grid-4" style={{ alignItems: 'start' }}>
            <NairaField label="Bill today" value={amount} onChange={setAmount} error={amountError} />
            <NumberField label="Months of saving" value={months} onChange={setMonths} min={1} max={MAX_MONTHS} error={monthsError} />
            <NairaField
              label="Monthly amount"
              value={monthly || null}
              onChange={(n) => setMonthlyOverride(n)}
              hint={monthlyOverride === null ? 'Even split of the target. Type to change.' : undefined}
              error={monthlyOverride !== null && !(monthlyOverride > 0) ? 'Use an amount above ₦0.' : undefined}
            />
            <div className="field">
              <span className="label">Target on the due date</span>
              <span className="num" style={{ fontSize: '1.25rem', paddingTop: 8 }}>
                {target ? formatNgn(target) : '—'}
              </span>
              <span className="hint">
                {active.escalation > 0 ? `Includes ${formatPct(active.escalation)} a year increase.` : 'No yearly increase.'}
                {monthlyOverride !== null && (
                  <>
                    {' '}
                    <button type="button" className="link small" onClick={() => setMonthlyOverride(null)}>
                      Reset to even split
                    </button>
                  </>
                )}
              </span>
            </div>
          </div>
          <div className="row" style={{ marginTop: 16, alignItems: 'end', justifyContent: 'space-between' }}>
            <Segmented label="Save into" value={asset} onChange={setAsset} options={ASSET_OPTIONS} />
            <Switch
              label={`Include single-source data before ${formatDate(SINGLE_SOURCE_BEFORE)}`}
              checked={singleSource}
              onChange={setSingleSource}
              describedBy={singleSource ? warnId : undefined}
            />
          </div>
          {singleSource && (
            <div id={warnId} style={{ marginTop: 14 }}>
              <Notice kind="warn" icon={<IconAlert size={18} />}>
                Before {formatDate(SINGLE_SOURCE_BEFORE)} CoinGecko’s NGN prices come from one endpoint only and could not be
                cross-checked. They are also from the managed-rate era. Treat results that lean on them with extra caution.
              </Notice>
            </div>
          )}
          {ASSETS[asset].note && (
            <p className="small muted" style={{ margin: '12px 0 0' }}>
              {ASSETS[asset].note}
            </p>
          )}
        </Card>

        <div aria-live="polite" aria-busy={pending || snap.loading}>
          {snap.loading && <p className="loading">Loading NGN history…</p>}
          {!snap.loading && outcome?.kind === 'error' && <Notice kind="warn">{outcome.message}</Notice>}
          {outcome?.kind === 'cash' && (
            <Card className="card-pad stack">
              <h2 className="h3" style={{ margin: 0 }}>
                Naira cash has no history to test
              </h2>
              <p className="muted" style={{ margin: 0 }}>
                Cash in naira holds its naira value, so there is nothing to replay: {formatNgn(monthly)} a month for {months}{' '}
                months adds up to {formatNgn(outcome.result.contributedNgn)} against a target of {formatNgn(outcome.result.targetNgn)}.
              </p>
              <p className="h2" style={{ margin: 0 }}>
                {outcome.result.covered ? 'Covers the bill' : `Short by ${formatNgn(outcome.result.shortfallNgn)}`}
              </p>
              <p className="small muted" style={{ margin: 0 }}>
                Covering it in cash takes {formatNgn(Math.ceil(outcome.result.requiredMonthlyNgn))}/mo. This ignores interest
                on savings and assumes the bill rises only by the increase you set.
              </p>
            </Card>
          )}
        </div>

        {s && r && (
          <>
            <div className="grid-2" style={{ alignItems: 'stretch' }}>
              <Reveal>
                <Card className="card-pad" style={{ display: 'grid', justifyItems: 'center', height: '100%' }}>
                  <Gauge
                    value={s.coverRate}
                    label="of start dates covered the bill"
                    sublabel={`${formatNgn(monthly)}/mo · ${ASSETS[asset].label} · ${r.windows.length.toLocaleString('en-US')} start dates`}
                  />
                </Card>
              </Reveal>
              <Reveal delay={0.06}>
                <Card className="card-pad stack top" style={{ height: '100%' }}>
                  <div className="card-title">
                    <h2 className="h3" style={{ margin: 0 }}>
                      Outcome statistics
                    </h2>
                    <span className="tag">engine output</span>
                  </div>
                  <dl className="kv">
                    <dt>Cover rate</dt>
                    <dd>{formatPct(s.coverRate)}</dd>
                    <dt>Worst shortfall</dt>
                    <dd>
                      {s.worstShortfallNgn > 0
                        ? `${formatNgn(s.worstShortfallNgn)} (${formatPct(s.worstShortfallPct)}), start ${formatDate(s.worstWindowStart)}`
                        : 'none: every start covered'}
                    </dd>
                    <dt>10th percentile end value</dt>
                    <dd>{p10 !== null ? `${p10.toFixed(2)}× the bill` : 'n/a'}</dd>
                    <dt>Median end value</dt>
                    <dd>
                      {s.medianRatio.toFixed(2)}× ({formatNgn(s.medianEndValueNgn, { compact: true })})
                    </dd>
                    <dt>Independent years</dt>
                    <dd>
                      {s.independentYears} ({s.independentWindows} non-overlapping {s.independentWindows === 1 ? 'window' : 'windows'})
                    </dd>
                    <dt>Start dates</dt>
                    <dd>
                      {formatDate(s.firstStart)} to {formatDate(s.lastStart)}
                    </dd>
                  </dl>
                  {s.independentWindows < 5 && (
                    <Notice kind="warn">
                      Only {s.independentWindows} non-overlapping {s.independentWindows === 1 ? 'window fits' : 'windows fit'} in this
                      history. The cover rate rests on very few truly separate outcomes.
                    </Notice>
                  )}
                </Card>
              </Reveal>
            </div>

            <Reveal>
              <Card as="section" className="card-pad stack" aria-labelledby="regime-title">
                <div className="card-title">
                  <h2 id="regime-title" className="h3" style={{ margin: 0 }}>
                    Regime flag: before and after the naira float
                  </h2>
                  <span className="tag tag-dashed">{formatDate(NAIRA_FLOAT_DATE)}</span>
                </div>
                <p className="small muted" style={{ margin: 0 }}>
                  {r.regimeNote}
                </p>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Start dates</th>
                        <th scope="col">Windows</th>
                        <th scope="col">Cover rate</th>
                        <th scope="col">Worst</th>
                        <th scope="col">Independent years</th>
                      </tr>
                    </thead>
                    <tbody>
                      <RegimeRow name="All" s={r.all} />
                      <RegimeRow name={`Before float (pre ${formatMonth(NAIRA_FLOAT_DATE)})`} s={r.preFloat} />
                      <RegimeRow name="After float" s={r.postFloat} />
                    </tbody>
                  </table>
                </div>
                {r.skippedWindows > 0 && (
                  <p className="tiny faint" style={{ margin: 0 }}>
                    {r.skippedWindows.toLocaleString('en-US')} start dates were skipped because a contribution date fell in a gap in the
                    price data.
                  </p>
                )}
              </Card>
            </Reveal>

            <Reveal>
              <Card as="section" className="card-pad stack" aria-labelledby="outcomes-title">
                <div className="card-title">
                  <h2 id="outcomes-title" className="h3" style={{ margin: 0 }}>
                    End value by start month
                  </h2>
                  <span className="small muted">{bars.length} months shown (first start date of each)</span>
                </div>
                <OutcomeBars
                  bars={bars}
                  label={`End value as a multiple of the bill for ${ASSETS[asset].label} at ${formatNgn(monthly)} a month, by start month`}
                />
                <Legend
                  items={[
                    { kind: 'solid', label: 'Covered (≥ 1× the bill)' },
                    { kind: 'hatch', label: 'Shortfall (< 1×)' },
                    { kind: 'line', label: 'Bill (1×)' },
                    { kind: 'dash', label: `Naira float, ${formatDate(NAIRA_FLOAT_DATE)}` },
                  ]}
                />
                <ChartFoot note={`${ASSETS[asset].short} NGN daily closes`} />
              </Card>
            </Reveal>
          </>
        )}

        {historyId && priceSeries.length > 1 && (
          <Reveal>
            <Card as="section" className="card-pad stack" aria-labelledby="price-title">
              <div className="card-title">
                <h2 id="price-title" className="h3" style={{ margin: 0 }}>
                  {ASSETS[asset].short} price in naira
                </h2>
                <span className="small muted">log scale</span>
              </div>
              <PriceLine series={priceSeries} label={`${ASSETS[asset].short} price in naira`} showSingleSource={singleSource} />
              <Legend
                items={[
                  { kind: 'line', label: 'NGN daily close' },
                  { kind: 'dash', label: 'Naira float' },
                  ...(singleSource ? [{ kind: 'track' as const, label: 'Single-source NGN data' }] : []),
                ]}
              />
              <ChartFoot />
            </Card>
          </Reveal>
        )}

        <p className="small muted">
          Next: <Link to="/plan">find the monthly amount that covers 90% of start dates</Link>, or read{' '}
          <Link to="/method">how the backtest works</Link>.
        </p>
      </div>
    </div>
  );
}
