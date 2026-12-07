import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useBills } from '../app/bills';
import { useSnapshot } from '../app/data';
import { Card, Reveal } from '../app/motion';
import { useSolve } from '../app/useScenario';
import { ChartFoot, Legend, Notice } from '../components/chart-kit';
import { HBars } from '../components/charts';
import { Switch } from '../components/fields';
import { IconCheck } from '../components/Icons';
import { newId, todayIso, type SavedPlan } from '../lib/bill';
import { useCreatePot } from '../app/useCreatePot';
import { HoldLine } from '../components/pot/Holdings';
import { FEATURES } from '../app/features';
import { goldProxy, rankGoldByDepth, suggestedGold, type MintDepth } from '../lib/derive';
import { formatDate, formatMonth, formatNgn, formatPct, formatUsd } from '../lib/format';
import { DEFAULT_HISTORY_START, SINGLE_SOURCE_BEFORE, runScenario, type AssetKey, type SolveOutcome } from '../lib/scenario';

const TARGET = 0.9;

type Choice = 'ngn-cash' | 'usd-coin' | 'gold' | 'solana';

function monthlyOf(s: SolveOutcome | null): number | null {
  if (!s) return null;
  if (s.kind === 'market') return s.solve.monthlyNgn;
  if (s.kind === 'cash') return s.monthlyNgn;
  return null;
}

function concentratedText(d: MintDepth): string {
  if (d.usdcPools === 0) return '—';
  return d.concentrated === true ? 'yes (CLMM)' : d.concentrated === 'unknown' ? 'unknown' : 'no';
}

export default function PlanPage() {
  const { active, activeNote, bill, savePlan } = useBills();
  const snap = useSnapshot();
  const ranked = useMemo(() => rankGoldByDepth(snap.depths), [snap.depths]);
  const suggested = useMemo(() => suggestedGold(snap.depths), [snap.depths]);
  const [goldPick, setGoldPick] = useState<string | null>(null);
  const gold = ranked.find((d) => d.coinId === goldPick) ?? suggested ?? ranked[0] ?? null;
  const goldAsset: AssetKey = gold ? goldProxy(gold.coinId) : 'pax-gold';
  const [singleSource, setSingleSource] = useState(false);
  const [saved, setSaved] = useState<{ choice: Choice; ok: boolean } | null>(null);

  const base = { months: active.months, billNgn: active.amountNgn, escalation: active.escalation, includeSingleSource: singleSource, targetCoverRate: TARGET };
  const cash = useSolve({ ...base, asset: 'ngn-cash' });
  const usdc = useSolve({ ...base, asset: 'usd-coin' });
  const goldSolve = useSolve({ ...base, asset: goldAsset });
  const sol = useSolve({ ...base, asset: 'solana' });

  const rows: Array<{ choice: Choice; asset: AssetKey; name: string; solve: SolveOutcome | null; note?: string }> = [
    { choice: 'ngn-cash', asset: 'ngn-cash', name: 'Naira cash', solve: cash, note: 'Exact: the target split evenly. No market risk, no growth.' },
    { choice: 'usd-coin', asset: 'usd-coin', name: 'USDC', solve: usdc },
    {
      choice: 'gold',
      asset: goldAsset,
      name: gold ? `Gold (${gold.symbol})` : 'Tokenized gold',
      solve: goldSolve,
      note: gold ? `Backtested with ${goldAsset === 'tether-gold' ? 'XAUT' : 'PAXG'} NGN history as a price proxy.` : undefined,
    },
    { choice: 'solana', asset: 'solana', name: 'SOL', solve: sol },
  ];
  const cashMonthly = monthlyOf(cash);

  const createPot = useCreatePot();
  const [potSaved, setPotSaved] = useState<{ choice: Choice; ok: boolean; message?: string } | null>(null);

  const buildPlan = (row: (typeof rows)[number]): SavedPlan | null => {
    if (!bill || active.isExample) return null;
    const monthly = monthlyOf(row.solve);
    if (monthly === null) return null;
    const today = todayIso();
    let coverRate = 1;
    let windows = 0;
    let independentYears = 0;
    if (row.asset !== 'ngn-cash') {
      const run = runScenario({
        series: snap.series,
        asset: row.asset,
        months: active.months,
        billNgn: active.amountNgn,
        escalation: active.escalation,
        monthlyNgn: monthly,
        includeSingleSource: singleSource,
      });
      if (run.kind !== 'market' || !run.result.all) return null;
      coverRate = run.result.all.coverRate;
      windows = run.result.all.windows;
      independentYears = run.result.all.independentYears;
    }
    return {
      id: newId(),
      bill,
      asset: row.asset,
      assetLabel: row.name,
      startDate: today,
      months: active.months,
      monthlyNgn: monthly,
      targetCoverRate: TARGET,
      coverRate,
      windows,
      independentYears,
      includeSingleSource: singleSource,
      savedAt: new Date().toISOString(),
    };
  };
  const onSave = (row: (typeof rows)[number]) => {
    const plan = buildPlan(row);
    if (plan) setSaved({ choice: row.choice, ok: savePlan(plan) });
  };
  const onSavePot = async (row: (typeof rows)[number]) => {
    const plan = buildPlan(row);
    if (!plan) return;
    if (!savePlan(plan)) return setPotSaved({ choice: row.choice, ok: false, message: 'This browser would not store the plan (private mode or storage turned off).' });
    const r = await createPot(plan);
    setPotSaved(r.ok ? { choice: row.choice, ok: true } : { choice: row.choice, ok: false, message: r.message });
  };

  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">Step 2 · Plan</span>
        <h1 className="h1">The monthly amount that would have worked 9 times in 10.</h1>
        <p className="lede">
          For each option the solver finds the smallest whole-naira monthly amount that covered the bill from at least{' '}
          {formatPct(TARGET)} of historical start dates.
        </p>
        {activeNote && <Notice kind="warn">{activeNote}</Notice>}
        <Notice>
          {active.isExample ? (
            <>
              Using the <strong>example bill</strong>: {formatNgn(active.amountNgn)} in {active.months} months.{' '}
              <Link to="/bill">Enter your own bill</Link> to plan it and save the plan.
            </>
          ) : (
            <>
              Planning <strong>{active.label}</strong>: {formatNgn(active.amountNgn)} due {formatDate(active.dueDate!)}, {active.months}{' '}
              monthly contributions{active.escalation > 0 ? `, rising ${formatPct(active.escalation)} a year` : ''}.
            </>
          )}
        </Notice>
        {FEATURES.wallet && <HoldLine />}
        {FEATURES.wallet && (
          <p className="small muted" style={{ margin: 0 }}>
            USDC and SOL plans can be saved as a pot and funded on devnet (test funds, no value). Gold stays plannable; gold funding is
            mainnet-only and not enabled.
          </p>
        )}
      </header>

      <div className="stack" style={{ gap: 24 }}>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Switch label={`Include single-source NGN data (before ${formatDate(SINGLE_SOURCE_BEFORE)})`} checked={singleSource} onChange={setSingleSource} />
        </div>

        <Reveal>
          <Card as="section" className="card-pad stack" aria-labelledby="compare-title">
            <div className="card-title">
              <h2 id="compare-title" className="h3" style={{ margin: 0 }}>
                Monthly amount for {formatPct(TARGET)} cover
              </h2>
              <span className="tag">engine output</span>
            </div>
            {snap.loading ? (
              <p className="loading">Loading NGN history…</p>
            ) : (
              <HBars
                label={`Monthly naira needed for ${formatPct(TARGET)} cover, per option`}
                format={(n) => `${formatNgn(n)}/mo`}
                rows={rows.map((r) => ({
                  key: r.choice,
                  label: r.name,
                  value: monthlyOf(r.solve),
                  kind: r.choice === 'ngn-cash' ? 'hatch' : 'solid',
                  note: r.solve?.kind === 'error' ? r.solve.message : r.note,
                }))}
              />
            )}
            <Legend
              items={[
                { kind: 'solid', label: 'Market asset, solved on history' },
                { kind: 'hatch', label: 'Naira cash, exact' },
              ]}
            />
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Option</th>
                    <th scope="col">Monthly</th>
                    <th scope="col">vs cash</th>
                    <th scope="col">Achieved cover</th>
                    <th scope="col">Start dates</th>
                    <th scope="col">
                      <span className="sr-only">Save</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const mth = monthlyOf(r.solve);
                    return (
                      <tr key={r.choice}>
                        <th scope="row">{r.name}</th>
                        <td className="num">{mth !== null ? formatNgn(mth) : 'n/a'}</td>
                        <td className="num">
                          {mth !== null && cashMonthly ? (r.choice === 'ngn-cash' ? '—' : `${mth <= cashMonthly ? '−' : '+'}${formatPct(Math.abs(mth / cashMonthly - 1))}`) : 'n/a'}
                        </td>
                        <td className="num">
                          {r.solve?.kind === 'market' ? formatPct(r.solve.solve.achievedCoverRate) : r.solve?.kind === 'cash' ? '100% (exact)' : 'n/a'}
                        </td>
                        <td className="num">{r.solve?.kind === 'market' ? r.solve.solve.windows.toLocaleString('en-US') : '—'}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={active.isExample || mth === null}
                            onClick={() => onSave(r)}
                            aria-label={`Save the ${r.name} plan`}
                          >
                            {saved?.choice === r.choice && saved.ok ? (
                              <>
                                <IconCheck size={16} /> Saved
                              </>
                            ) : (
                              'Save plan'
                            )}
                          </button>
                          {FEATURES.wallet && (r.choice === 'usd-coin' || r.choice === 'solana') && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              style={{ marginLeft: 8 }}
                              disabled={active.isExample || mth === null}
                              onClick={() => void onSavePot(r)}
                              aria-label={`Save the ${r.name} plan as a devnet pot`}
                            >
                              {potSaved?.choice === r.choice && potSaved.ok ? (
                                <>
                                  <IconCheck size={16} /> Pot created
                                </>
                              ) : (
                                'Save as pot'
                              )}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div aria-live="polite">
              {saved?.ok && (
                <Notice icon={<IconCheck size={18} />}>
                  Plan saved to this browser. <Link to="/pot">See it in your Pot</Link>.
                </Notice>
              )}
              {saved && !saved.ok && <Notice kind="warn">This browser would not store the plan (private mode or storage turned off).</Notice>}
              {potSaved?.ok && (
                <Notice icon={<IconCheck size={18} />}>
                  Pot created with a commitment to this plan. <Link to="/pot">Set its address and fund it in your Pot</Link> (devnet, test
                  funds).
                </Notice>
              )}
              {potSaved && !potSaved.ok && <Notice kind="warn">{potSaved.message}</Notice>}
            </div>
            <ChartFoot note={singleSource ? 'includes single-source NGN data' : `start dates from ${formatMonth(DEFAULT_HISTORY_START)}`} />
          </Card>
        </Reveal>

        <Reveal>
          <Card as="section" className="card-pad stack" aria-labelledby="gold-title">
            <div className="card-title">
              <h2 id="gold-title" className="h3" style={{ margin: 0 }}>
                Which gold token to hold
              </h2>
              <span className="tag">ranked by USDC-side depth</span>
            </div>
            <p className="small muted" style={{ margin: 0 }}>
              Every gold mint below is verified on Solana. IléPot suggests the one you could sell the most of into USDC, skipping
              issuer-managed depth. Pick another to see its plan; the backtest uses its price proxy either way.
            </p>
            {snap.loading ? (
              <p className="loading">Loading pools…</p>
            ) : ranked.length === 0 ? (
              <p className="muted">No verified gold mints in this snapshot.</p>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Token</th>
                      <th scope="col">USDC-side depth</th>
                      <th scope="col">Largest pool share</th>
                      <th scope="col">Concentrated liquidity</th>
                      <th scope="col">Flags</th>
                      <th scope="col">
                        <span className="sr-only">Choose</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranked.map((d) => {
                      const chosen = gold?.coinId === d.coinId;
                      return (
                        <tr key={d.mint}>
                          <th scope="row">
                            {d.symbol}
                            {suggested?.coinId === d.coinId && <span className="tag tag-solid" style={{ marginLeft: 8 }}>suggested</span>}
                          </th>
                          <td className="num">{d.usdcDepthUsd > 0 ? formatUsd(d.usdcDepthUsd) : 'no USDC pool'}</td>
                          <td className="num">{d.usdcPools ? formatPct(d.topPoolShare) : '—'}</td>
                          <td>{concentratedText(d)}</td>
                          <td className="small">
                            {d.issuerManaged ? <span className="tag tag-dashed" title={d.issuerManaged}>issuer-managed</span> : null}
                            {!d.issuerManaged && d.usdcPools > 0 && d.topPoolShare > 0.9 ? <span className="tag tag-dashed">one pool</span> : null}
                            {d.usdcDepthUsd === 0 ? <span className="tag tag-dashed">cannot exit to USDC</span> : null}
                          </td>
                          <td>
                            <button type="button" className="btn btn-sm" aria-pressed={chosen} onClick={() => setGoldPick(d.coinId)}>
                              {chosen ? 'Chosen' : 'Choose'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {gold?.issuerManaged && (
              <Notice kind="warn">
                {gold.symbol}: {gold.issuerManaged}
              </Notice>
            )}
            {gold && gold.usdcDepthUsd === 0 && (
              <Notice kind="warn">{gold.symbol} has no USDC pool in this snapshot, so a pot held in it could not be sold to USDC on-chain.</Notice>
            )}
            <ChartFoot note={<Link to="/exit">Check exit depth for a pot size</Link>} />
          </Card>
        </Reveal>

        <p className="small muted">
          A plan is evidence from history, not a promise. See <Link to="/method#limits">the known limits</Link>.
        </p>
      </div>
    </div>
  );
}
