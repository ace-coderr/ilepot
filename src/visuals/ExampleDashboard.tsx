import { useState } from 'react';
import { Link } from 'react-router';
import { EXAMPLE } from '../app/bills';
import { useBacktest, useSolve, evenSplit } from '../app/useScenario';
import { useSnapshot } from '../app/data';
import { Gauge } from '../components/Gauge';
import { OutcomeBars } from '../components/charts';
import { ChartFoot, Legend } from '../components/chart-kit';
import { NairaField, Segmented } from '../components/fields';
import { IconBill, IconBook, IconExit, IconHistory, IconPot, IconTarget } from '../components/Icons';
import { formatMonth, formatNgn, formatPct } from '../lib/format';
import { ASSETS, DEFAULT_HISTORY_START, monthlyBars, type AssetKey } from '../lib/scenario';

type DashAsset = Extract<AssetKey, 'usd-coin' | 'pax-gold' | 'solana'>;

/**
 * The landing page's signature visual: a framed dashboard running the real
 * engine on the real snapshot for a labelled example bill. Visitors can change
 * the amount, months and asset; every number re-computes from the engine.
 */
export default function ExampleDashboard() {
  const snap = useSnapshot();
  const [amount, setAmount] = useState<number | null>(EXAMPLE.amountNgn);
  const [months, setMonths] = useState<'6' | '12' | '18' | '24'>(String(EXAMPLE.months) as '12');
  const [asset, setAsset] = useState<DashAsset>('usd-coin');
  const m = Number(months);
  const bill = amount ?? 0;
  const monthly = evenSplit(bill, m);
  const { outcome, pending } = useBacktest({ asset, months: m, billNgn: bill, escalation: EXAMPLE.escalation, monthlyNgn: monthly });
  const solve = useSolve({ asset, months: m, billNgn: bill, escalation: EXAMPLE.escalation });
  const cash = useSolve({ asset: 'ngn-cash', months: m, billNgn: bill, escalation: EXAMPLE.escalation });
  const amountError =
    amount === null ? 'Enter an amount.' : amount <= 0 ? 'Use an amount above ₦0.' : amount > 1e12 ? 'Use an amount under ₦1 trillion.' : undefined;

  const r = outcome?.kind === 'market' ? outcome.result : null;
  const s = r?.all ?? null;
  const bars = r ? monthlyBars(r.windows) : [];

  return (
    <div className="card dash" aria-label="Example bill dashboard">
      <div className="dash-chrome">
        <div className="dash-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="dash-url">ilepot · history lab · example bill</div>
        <span className="tag">Example bill</span>
      </div>
      <div className="dash-shell">
        <div className="dash-rail" aria-hidden="true">
          <span>
            <IconBill size={18} />
          </span>
          <span data-active="true">
            <IconHistory size={18} />
          </span>
          <span>
            <IconTarget size={18} />
          </span>
          <span>
            <IconPot size={18} />
          </span>
          <span>
            <IconExit size={18} />
          </span>
          <span className="dash-rail-sep" />
          <span>
            <IconBook size={18} />
          </span>
        </div>
        <div>
          <div className="dash-tabs" aria-hidden="true">
            <span data-active="true">Cover rate</span>
            <span>Outcomes</span>
            <span>Plan</span>
          </div>
          <div className="dash-body">
            <div className="stack" style={{ gap: 16 }}>
              <div className="grid-2" style={{ gap: 12 }}>
                <NairaField label="Bill amount" value={amount} onChange={setAmount} error={amountError} />
                <Segmented
                  label="Months to save"
                  value={months}
                  onChange={setMonths}
                  options={[
                    { value: '6', label: '6' },
                    { value: '12', label: '12' },
                    { value: '18', label: '18' },
                    { value: '24', label: '24' },
                  ]}
                />
              </div>
              <Segmented
                label="Save into"
                value={asset}
                onChange={setAsset}
                options={[
                  { value: 'usd-coin', label: 'USDC' },
                  { value: 'pax-gold', label: 'Gold' },
                  { value: 'solana', label: 'SOL' },
                ]}
              />
              <div className="panel" aria-live="polite" aria-busy={pending || snap.loading}>
                {snap.loading && <p className="muted">Loading the snapshot…</p>}
                {!snap.loading && outcome?.kind === 'error' && <p className="muted">{outcome.message}</p>}
                {!snap.loading && amountError && !outcome && <p className="muted">{amountError}</p>}
                {s && (
                  <div style={{ display: 'grid', justifyItems: 'center' }}>
                    <Gauge
                      value={s.coverRate}
                      label="of start dates covered the bill"
                      sublabel={`${formatNgn(monthly)}/mo · ${ASSETS[asset].label} · from ${formatMonth(DEFAULT_HISTORY_START)}`}
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="stack" style={{ gap: 16, gridTemplateRows: 'auto 1fr' }}>
              <div className="panel">
                <div className="card-title">
                  <h3 className="h3">Plan summary</h3>
                  <span className="tag">engine output</span>
                </div>
                {s && solve?.kind === 'market' && cash?.kind === 'cash' ? (
                  <dl className="kv">
                    <dt>Even split, {m} months</dt>
                    <dd>{formatNgn(monthly)}/mo</dd>
                    <dt>Cover rate at even split</dt>
                    <dd>{formatPct(s.coverRate)}</dd>
                    <dt>Monthly for 90% cover</dt>
                    <dd>{formatNgn(solve.solve.monthlyNgn)}/mo</dd>
                    <dt>Naira cash needs</dt>
                    <dd>{formatNgn(cash.monthlyNgn)}/mo</dd>
                    <dt>Worst shortfall</dt>
                    <dd>{s.worstShortfallNgn > 0 ? `${formatNgn(s.worstShortfallNgn, { compact: true })} (${formatPct(s.worstShortfallPct)})` : 'none'}</dd>
                    <dt>Start dates tested</dt>
                    <dd>{s.windows.toLocaleString('en-US')}</dd>
                    <dt>Independent years</dt>
                    <dd>{s.independentYears}</dd>
                  </dl>
                ) : (
                  <p className="muted small">{solve?.kind === 'error' ? solve.message : 'Computing…'}</p>
                )}
              </div>
              {bars.length > 0 && (
                <div className="panel" style={{ display: 'grid', alignContent: 'center' }}>
                  <OutcomeBars bars={bars} height={170} label={`Example bill outcomes for ${ASSETS[asset].label}, end value as a multiple of the bill, by start month`} />
                  <div style={{ marginTop: 10 }}>
                    <Legend
                      items={[
                        { kind: 'solid', label: 'Covered' },
                        { kind: 'hatch', label: 'Shortfall' },
                        { kind: 'line', label: 'Bill (1×)' },
                        { kind: 'dash', label: 'Naira float' },
                      ]}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
          <div style={{ padding: '0 clamp(16px, 2.5vw, 24px) 18px' }}>
            <ChartFoot note={<Link to="/history">Open the History Lab</Link>} />
          </div>
        </div>
      </div>
    </div>
  );
}
