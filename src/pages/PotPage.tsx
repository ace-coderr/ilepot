import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useBills } from '../app/bills';
import { useSnapshot } from '../app/data';
import { FEATURES } from '../app/features';
import { Card, Reveal } from '../app/motion';
import { Notice } from '../components/chart-kit';
import { IconWallet } from '../components/Icons';
import { contributionDates, planStatus, todayIso, type PlanStatus, type SavedPlan } from '../lib/bill';
import { formatDate, formatNgn, formatPct } from '../lib/format';
import { runScenario, type AssetKey } from '../lib/scenario';

function statusText(s: PlanStatus): string {
  switch (s.kind) {
    case 'not-started':
      return `Not started. First contribution date ${formatDate(s.nextDate)}.`;
    case 'in-progress':
      return `${s.dated} contribution ${s.dated === 1 ? 'date has' : 'dates have'} arrived. Next: ${formatDate(s.nextDate)}.`;
    case 'all-dated':
      return 'Every contribution date has arrived. The bill is not yet due.';
    case 'due-passed':
      return 'The due date has passed.';
  }
}

function PlanCard({ plan, onRemove }: { plan: SavedPlan; onRemove: () => void }) {
  const snap = useSnapshot();
  const today = todayIso();
  const status = planStatus(plan, today);
  const dates = useMemo(() => contributionDates(plan.startDate, plan.months), [plan.startDate, plan.months]);
  const [open, setOpen] = useState(false);
  // Re-run the engine on today's snapshot: history grows every day, so the cover rate can move.
  const now = useMemo(() => {
    if (snap.loading || plan.asset === 'ngn-cash') return null;
    return runScenario({
      series: snap.series,
      asset: plan.asset as AssetKey,
      months: plan.months,
      billNgn: plan.bill.amountNgn,
      escalation: plan.bill.escalation,
      monthlyNgn: plan.monthlyNgn,
      includeSingleSource: plan.includeSingleSource,
    });
  }, [snap.loading, snap.series, plan]);
  const nowRate = now?.kind === 'market' ? now.result.all?.coverRate ?? null : null;

  return (
    <Card as="article" className="card-pad stack" aria-labelledby={`plan-${plan.id}`}>
      <div className="card-title">
        <h2 id={`plan-${plan.id}`} className="h3" style={{ margin: 0 }}>
          {plan.bill.label || 'Untitled bill'} · {plan.assetLabel}
        </h2>
        <span className="tag tag-dashed">{status.kind.replace('-', ' ')}</span>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {statusText(status)}
      </p>
      <dl className="kv">
        <dt>Bill</dt>
        <dd>
          {formatNgn(plan.bill.amountNgn)} due {formatDate(plan.bill.dueDate)}
        </dd>
        <dt>Monthly</dt>
        <dd>
          {formatNgn(plan.monthlyNgn)} × {plan.months}
        </dd>
        <dt>Contribution dates arrived</dt>
        <dd>
          {status.dated} of {plan.months}
        </dd>
        <dt>Cover rate when saved</dt>
        <dd>{plan.asset === 'ngn-cash' ? 'exact (cash)' : `${formatPct(plan.coverRate)} of ${plan.windows.toLocaleString('en-US')} start dates`}</dd>
        {plan.asset !== 'ngn-cash' && (
          <>
            <dt>Cover rate on today’s snapshot</dt>
            <dd>
              {snap.loading
                ? 'computing…'
                : nowRate !== null
                  ? formatPct(nowRate)
                  : now?.kind === 'error'
                    ? now.message
                    : 'n/a'}
            </dd>
          </>
        )}
        <dt>Saved</dt>
        <dd>{formatDate(plan.savedAt.slice(0, 10))}</dd>
      </dl>
      <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary className="small" style={{ cursor: 'pointer', minHeight: 44, display: 'flex', alignItems: 'center' }}>
          {open ? 'Hide' : 'Show'} the schedule ({dates.length} dates)
        </summary>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Date</th>
                <th scope="col">Amount</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {dates.map((d, i) => (
                <tr key={d}>
                  <td className="num">{i + 1}</td>
                  <td className="num">{formatDate(d)}</td>
                  <td className="num">{formatNgn(plan.monthlyNgn)}</td>
                  <td className="small">{i < status.dated ? 'date arrived, not funded' : 'upcoming'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <div className="row">
        <button type="button" className="btn btn-sm" onClick={onRemove}>
          Remove plan
        </button>
      </div>
    </Card>
  );
}

export default function PotPage() {
  const { plans, removePlan } = useBills();
  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">Step 3 · Pot</span>
        <h1 className="h1">Your saved plans.</h1>
        <p className="lede">Each plan keeps its schedule and is re-checked against the latest snapshot every visit.</p>
        {!FEATURES.wallet && (
          <Notice icon={<IconWallet size={18} />}>
            Funding arrives with wallet support. Until then IléPot does not hold, move or show any money: the pot tracks dates
            only, and nothing here is a balance.
          </Notice>
        )}
      </header>
      {plans.length === 0 ? (
        <Card className="card-pad stack">
          <h2 className="h3" style={{ margin: 0 }}>
            No saved plans yet
          </h2>
          <p className="muted" style={{ margin: 0 }}>
            <Link to="/bill">Enter a bill</Link>, then save a plan from the <Link to="/plan">Plan</Link> page.
          </p>
        </Card>
      ) : (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          {plans.map((p, i) => (
            <Reveal key={p.id} delay={i * 0.05}>
              <PlanCard plan={p} onRemove={() => removePlan(p.id)} />
            </Reveal>
          ))}
        </div>
      )}
    </div>
  );
}
