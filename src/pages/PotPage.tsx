import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useBills } from '../app/bills';
import { useSnapshot } from '../app/data';
import { FEATURES } from '../app/features';
import { Card, Reveal } from '../app/motion';
import { fundingEnabled, useSolana } from '../app/solana';
import { usePots } from '../app/pots';
import { useCreatePot } from '../app/useCreatePot';
import { ChartFoot, Notice } from '../components/chart-kit';
import { IconExternal, IconWallet } from '../components/Icons';
import { Holdings } from '../components/pot/Holdings';
import { PotCard } from '../components/pot/PotCard';
import { contributionDates, planStatus, todayIso, type PlanStatus, type SavedPlan } from '../lib/bill';
import { fundingAssetFor } from '../lib/pot';
import { CLUSTERS, shortAddress } from '../lib/solana-core';
import { formatDate, formatNgn, formatPct } from '../lib/format';
import { WalletNetworkTip } from '../components/WalletNetworkTip';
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
  const createPot = useCreatePot();
  const funding = fundingAssetFor(plan.asset);
  const [potError, setPotError] = useState<string | null>(null);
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
                  <td className="small">{i < status.dated ? 'date arrived' : 'upcoming'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {funding.asset ? (
        <p className="small muted" style={{ margin: 0 }}>
          Not a pot yet. Make it a pot to fund it on devnet and track each instalment on-chain.
        </p>
      ) : (
        <Notice>{funding.reason}</Notice>
      )}
      {potError && <Notice kind="warn">{potError}</Notice>}
      <div className="row" style={{ gap: 10 }}>
        {funding.asset && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void createPot(plan).then((r) => setPotError(r.ok ? null : r.message))}
          >
            Make it a pot
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={onRemove}>
          Remove plan
        </button>
      </div>
    </Card>
  );
}

function ConnectionCard() {
  const { cluster, session, openWallet } = useSolana();
  const info = CLUSTERS[cluster];
  return (
    <Card as="section" className="card-pad stack" aria-labelledby="conn-title">
      <div className="card-title wrap" style={{ marginBottom: 0 }}>
        <h2 id="conn-title" className="h3" style={{ margin: 0 }}>
          Wallet and network
        </h2>
        <span className="tag tag-dashed">{info.label}</span>
      </div>
      {session ? (
        <>
          <p className="small hold-line">
            Connected: <strong>{session.name}</strong> <span className="mono">{shortAddress(session.address)}</span> on {cluster}.
            <button type="button" className="btn btn-sm" onClick={openWallet}>
              Manage
            </button>
          </p>
          <WalletNetworkTip cluster={cluster} wallet={session.name} />
        </>
      ) : (
        <div className="row" style={{ gap: 12 }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={openWallet}>
            <IconWallet size={16} /> Connect wallet
          </button>
          <span className="small muted">Needed to sign here. Paying by Solana Pay QR needs no browser wallet.</span>
        </div>
      )}
      <Holdings />
      {cluster === 'devnet' ? (
        <p className="small muted" style={{ margin: 0 }}>
          Need test funds? Devnet SOL:{' '}
          <a className="link" href="https://faucet.solana.com" target="_blank" rel="noreferrer">
            faucet.solana.com <IconExternal size={14} />
          </a>
          . Devnet USDC:{' '}
          <a className="link" href="https://faucet.circle.com" target="_blank" rel="noreferrer">
            faucet.circle.com <IconExternal size={14} />
          </a>{' '}
          (choose Solana Devnet).
        </p>
      ) : (
        <Notice kind="warn">
          Mainnet is read-only in this build: balances and exit checks work, funding is turned off. Switch the network pill to devnet to
          try funding with test funds.
        </Notice>
      )}
    </Card>
  );
}

export default function PotPage() {
  const { plans, removePlan } = useBills();
  const { cluster } = useSolana();
  const pots = usePots();
  const potPlanIds = useMemo(() => new Set(pots.map((p) => p.planId)), [pots]);
  const loose = plans.filter((p) => !potPlanIds.has(p.id));
  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">Step 3 · Pot</span>
        <h1 className="h1">Your pots, checked on-chain.</h1>
        <p className="lede">
          A pot is a saved plan, an address it is paid into and a reference key. Funded progress comes only from transactions on Solana
          that pass every check; nothing is counted from this browser.
        </p>
        <Notice kind="warn" icon={<IconWallet size={18} />}>
          <strong>Devnet · test funds, no value.</strong> Funding works on devnet only{FEATURES.mainnetFunding ? '' : '; mainnet funding is off'}.
          Gold plans can be saved but not funded, because the gold tokens exist only on mainnet. IléPot has no backend and no custom
          program: it never holds your funds.
        </Notice>
        {!fundingEnabled(cluster) && pots.length > 0 && (
          <Notice>The network pill is on mainnet (read-only). Your pots are on devnet; switch to devnet to fund them.</Notice>
        )}
      </header>
      <div className="stack" style={{ gap: 24 }}>
        <Reveal>
          <ConnectionCard />
        </Reveal>
        {pots.map((p, i) => (
          <Reveal key={p.id} delay={i * 0.05}>
            <PotCard pot={p} />
          </Reveal>
        ))}
        {plans.length === 0 && pots.length === 0 ? (
          <Card className="card-pad stack">
            <h2 className="h3" style={{ margin: 0 }}>
              No saved plans yet
            </h2>
            <p className="muted" style={{ margin: 0 }}>
              <Link to="/bill">Enter a bill</Link>, then save a plan (or save it as a pot) from the <Link to="/plan">Plan</Link> page.
            </p>
          </Card>
        ) : loose.length > 0 ? (
          <>
            <h2 className="h3" style={{ margin: '12px 0 0' }}>
              Saved plans
            </h2>
            <div className="grid-2" style={{ alignItems: 'start' }}>
              {loose.map((p, i) => (
                <Reveal key={p.id} delay={i * 0.05}>
                  <PlanCard plan={p} onRemove={() => removePlan(p.id)} />
                </Reveal>
              ))}
            </div>
          </>
        ) : null}
        {(pots.length > 0 || plans.length > 0) && <ChartFoot note="cover rates and instalment prices from the snapshot" />}
      </div>
    </div>
  );
}
