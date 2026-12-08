import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { fundingEnabled, loadSolana, useSolana } from '../../app/solana';
import { formatNgn } from '../../lib/format';
import type { Pot, PotProgress } from '../../lib/pot';
import { explorerTx, formatUnits, memoFor, shortAddress, solanaPayUrl } from '../../lib/solana-core';
import { Notice } from '../chart-kit';
import { Switch } from '../fields';
import { IconAlert, IconCheck, IconExternal } from '../Icons';
import { WalletNetworkTip } from '../WalletNetworkTip';
import '../../styles/solana.css';

const NET = { devnet: 'devnet', mainnet: 'mainnet' } as const;
const Qr = lazy(() => import('../Qr'));

type Flow =
  | { s: 'idle' }
  | { s: 'checking' }
  | { s: 'signing' }
  | { s: 'pending'; sig: string }
  | { s: 'confirmed'; sig: string }
  | { s: 'failed'; message: string; sig?: string }
  | { s: 'rejected'; message: string };

/** Lamports kept for fees (and the pot's token account rent on a first SPL payment). */
const SOL_FEE_MARGIN = 10_000n;
const SPL_SOL_NEEDED = 2_500_000n;

export function symbolOf(pot: Pick<Pot, 'asset' | 'cluster'>): string {
  return pot.asset === 'sol' ? 'SOL' : 'USDC';
}

export function FundPanel({ pot, progress, onFunded }: { pot: Pot; progress: PotProgress; onFunded: () => Promise<unknown> }) {
  const { cluster, setCluster, session, openWallet } = useSolana();
  const unfunded = progress.rows.filter((r) => !r.funded);
  const [pick, setPick] = useState<number>(progress.next?.n ?? 1);
  const [flow, setFlow] = useState<Flow>({ s: 'idle' });
  const [pay, setPay] = useState(false);
  const [devnetAck, setDevnetAck] = useState(false);
  const [watching, setWatching] = useState(false);
  const startedWith = useRef<string | null>(null);

  // Keep the picked instalment valid as instalments get funded.
  useEffect(() => {
    if (!unfunded.some((r) => r.n === pick) && progress.next) setPick(progress.next.n);
  }, [unfunded, pick, progress.next]);

  // Account switched or wallet disconnected mid-flow: abandon the flow; nothing is sent.
  const address = session?.address ?? null;
  useEffect(() => {
    if (startedWith.current && startedWith.current !== address && (flow.s === 'checking' || flow.s === 'signing')) {
      setFlow({ s: 'failed', message: 'The wallet account changed or disconnected before signing. Nothing was sent; start again.' });
      startedWith.current = null;
    }
  }, [address, flow.s]);

  // Solana Pay: watch the reference key for a while after the QR is shown.
  const funded = progress.rows.find((r) => r.n === pick)?.funded ?? false;
  useEffect(() => {
    if (!watching) return;
    if (funded) {
      setWatching(false);
      return;
    }
    let left = 22; // about 3 minutes at 8 s
    const t = setInterval(() => {
      if (--left <= 0) setWatching(false);
      void onFunded();
    }, 8_000);
    return () => clearInterval(t);
  }, [watching, funded, onFunded]);

  if (!fundingEnabled(pot.cluster)) {
    return <Notice kind="warn">Funding on {pot.cluster} is turned off in this build. This pot can be tracked but not funded here.</Notice>;
  }
  if (!pot.potAddress) return <Notice>Set the pot address above to fund this pot.</Notice>;
  if (!progress.next) {
    return (
      <Notice icon={<IconCheck size={18} />}>
        Every instalment is funded on-chain. Re-verify any time; progress is read from the chain, not stored here.
      </Notice>
    );
  }
  if (cluster !== pot.cluster) {
    return (
      <div className="stack" style={{ gap: 12 }}>
        <Notice kind="warn">
          <strong>Wrong network.</strong> This pot is on {NET[pot.cluster]}, but IléPot is set to {NET[cluster]}, so funding is paused to
          avoid paying on the wrong network. Switch IléPot to {NET[pot.cluster]} below, and set your wallet to {NET[pot.cluster]} too.
        </Notice>
        <div className="row">
          <button type="button" className="btn btn-sm" onClick={() => setCluster(pot.cluster)}>
            Switch IléPot to {NET[pot.cluster]}
          </button>
        </div>
      </div>
    );
  }

  const units = BigInt(pot.instalmentBaseUnits);
  const sym = symbolOf(pot);
  const memo = memoFor(pot.hash, pick);
  const busy = flow.s === 'checking' || flow.s === 'signing' || flow.s === 'pending';
  const devnet = pot.cluster === 'devnet';

  const signInWallet = async () => {
    if (!session) return openWallet();
    const from = session.address;
    startedWith.current = from;
    setFlow({ s: 'checking' });
    let sol: Awaited<ReturnType<typeof loadSolana>> | null = null;
    // The flow belongs to the account it started with: after every await, stop if that changed.
    const stale = () => startedWith.current !== from;
    try {
      sol = await loadSolana();
      await sol.checkCluster(pot.cluster);
      if (stale()) return;
      const conn = sol.connectionFor(pot.cluster);
      const payer = sol.toPublicKey(from);
      const mint = pot.mint ? sol.toPublicKey(pot.mint) : null;
      const program = mint ? await sol.tokenProgramFor(conn, mint) : undefined;
      const have = await sol.spendable(conn, payer, mint, program);
      const lamports = mint ? await sol.spendable(conn, payer, null) : have;
      if (stale()) return;
      const faucet = devnet ? (mint ? ' Get devnet USDC at faucet.circle.com.' : ' Get devnet SOL at faucet.solana.com.') : '';
      if (mint ? have < units : have < units + SOL_FEE_MARGIN) {
        setFlow({
          s: 'failed',
          message: `Insufficient balance: the wallet has ${formatUnits(have, pot.decimals)} ${sym}, the instalment needs ${formatUnits(units, pot.decimals)} ${sym}${mint ? '' : ' plus a small fee'}.${faucet}`,
        });
        startedWith.current = null;
        return;
      }
      if (mint && lamports < SPL_SOL_NEEDED) {
        setFlow({
          s: 'failed',
          message: `Insufficient SOL for fees: the wallet has ${formatUnits(lamports, 9)} SOL; keep at least ${formatUnits(SPL_SOL_NEEDED, 9)} SOL for the fee and the pot’s token account.${devnet ? ' Get devnet SOL at faucet.solana.com.' : ''}`,
        });
        startedWith.current = null;
        return;
      }
      const built = await sol.buildInstalmentTransaction(conn, {
        payer,
        pot: sol.toPublicKey(pot.potAddress!),
        reference: sol.toPublicKey(pot.reference),
        memo,
        amount: units,
        mint,
        decimals: pot.decimals,
        tokenProgram: program,
      });
      if (stale()) return; // account changed while building
      setFlow({ s: 'signing' });
      const sig = await sol.signAndSend(built.tx, pot.cluster, from, () => !stale());
      startedWith.current = null;
      setFlow({ s: 'pending', sig });
      try {
        await sol.confirm(pot.cluster, sig, built.blockhash, built.lastValidBlockHeight);
      } catch (e) {
        setFlow({ s: 'failed', sig, message: (e as Error).message });
        void onFunded(); // the failed transaction is still listed as unmatched
        return;
      }
      setFlow({ s: 'confirmed', sig });
      void onFunded();
    } catch (e) {
      if (stale()) return; // the account-change effect already reported it
      startedWith.current = null;
      const err = e as Error;
      if (sol && err instanceof sol.WalletRejected) setFlow({ s: 'rejected', message: err.message });
      else setFlow({ s: 'failed', message: err.message });
    }
  };

  let url: string | null = null;
  try {
    url = solanaPayUrl({
      recipient: pot.potAddress,
      amountBaseUnits: units,
      decimals: pot.decimals,
      splToken: pot.mint,
      reference: pot.reference,
      label: 'IléPot',
      message: `${pot.label}: instalment ${pick} of ${pot.schedule.length}`,
      memo,
    });
  } catch {
    url = null;
  }

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="grid-2" style={{ alignItems: 'end', gap: 12 }}>
        <label className="field">
          <span className="label">Instalment to pay</span>
          <select className="select" value={pick} onChange={(e) => setPick(Number(e.target.value))} disabled={busy}>
            {unfunded.map((r) => (
              <option key={r.n} value={r.n}>
                #{r.n} · {r.date}
                {r.dueNow ? ' · due' : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span className="label">Amount</span>
          <span className="num" style={{ fontSize: '1.15rem', paddingTop: 6 }}>
            {formatUnits(units, pot.decimals)} {sym}
          </span>
          <span className="hint">
            {formatNgn(pot.monthlyNgn)} at the plan’s snapshot price{devnet ? '. Devnet tokens have no value.' : '.'}
          </span>
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Memo <span className="mono">{memo}</span> · to {shortAddress(pot.potAddress)}
      </p>
      <div className="row" style={{ gap: 10 }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void signInWallet()} disabled={busy}>
          {session ? 'Sign in wallet' : 'Connect wallet to sign'}
        </button>
        <button type="button" className="btn btn-sm" aria-expanded={pay} onClick={() => setPay((p) => !p)} disabled={!url}>
          {pay ? 'Hide Solana Pay' : 'Solana Pay'}
        </button>
      </div>
      {session && <WalletNetworkTip cluster={pot.cluster} wallet={session.name} />}

      <div aria-live="polite" className="stack" style={{ gap: 10 }}>
        {flow.s === 'checking' && <p className="status-line">Checking the network and your balance…</p>}
        {flow.s === 'signing' && (
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <p className="status-line" style={{ margin: 0 }}>
              Approve the {pot.cluster} transaction in {session?.name ?? 'your wallet'}…
            </p>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                startedWith.current = null;
                setFlow({ s: 'rejected', message: 'Cancelled in IléPot; nothing was sent from this page. Close the wallet window if it is still open.' });
              }}
            >
              Cancel
            </button>
          </div>
        )}
        {flow.s === 'pending' && (
          <p className="status-line">
            Pending: sent, waiting for confirmation.{' '}
            <a className="link" href={explorerTx(flow.sig, pot.cluster)} target="_blank" rel="noreferrer">
              View <IconExternal size={14} />
            </a>
          </p>
        )}
        {flow.s === 'confirmed' && (
          <Notice icon={<IconCheck size={18} />}>
            Confirmed on {pot.cluster}.{' '}
            <a className="link" href={explorerTx(flow.sig, pot.cluster)} target="_blank" rel="noreferrer">
              View transaction <IconExternal size={14} />
            </a>{' '}
            Progress below updates from the chain once the verifier accepts it.
          </Notice>
        )}
        {flow.s === 'rejected' && <Notice kind="warn">{flow.message}</Notice>}
        {flow.s === 'failed' && (
          <Notice kind="warn" icon={<IconAlert size={18} />}>
            Failed: {flow.message}{' '}
            {flow.sig && (
              <a className="link" href={explorerTx(flow.sig, pot.cluster)} target="_blank" rel="noreferrer">
                View <IconExternal size={14} />
              </a>
            )}
          </Notice>
        )}
      </div>

      {pay && url && (
        <div className="stack" style={{ gap: 12 }}>
          {devnet && (
            <Notice kind="warn">
              A Solana Pay link carries no network. Set your wallet app to <strong>devnet</strong> before you scan: on mainnet it
              would try to send real funds, and that payment would not count here (wrong cluster).
            </Notice>
          )}
          {devnet && !devnetAck ? (
            <Switch label="My wallet app is set to devnet" checked={devnetAck} onChange={setDevnetAck} />
          ) : (
            <div className="grid-2" style={{ alignItems: 'start', gap: 16 }}>
              <Suspense fallback={<div className="qr" aria-hidden="true" />}>
                <Qr value={url} label={`Solana Pay QR code for instalment ${pick}`} />
              </Suspense>
              <div className="stack" style={{ gap: 10 }}>
                <p className="small" style={{ margin: 0 }}>
                  Scan with a Solana Pay wallet, or open the link on this device. The request includes the pot’s reference key and the
                  instalment memo, so the payment can be found and checked on-chain.
                </p>
                <p className="pay-url">{url}</p>
                <div className="row" style={{ gap: 10 }}>
                  <a className="btn btn-sm" href={url}>
                    Open in wallet
                  </a>
                  <button type="button" className="btn btn-sm" onClick={() => void navigator.clipboard?.writeText(url!)}>
                    Copy link
                  </button>
                  <button type="button" className="btn btn-sm" aria-pressed={watching} onClick={() => setWatching((w) => !w)}>
                    {watching ? 'Stop watching' : 'Watch for payment'}
                  </button>
                </div>
                {watching && (
                  <p className="small muted" role="status" style={{ margin: 0 }}>
                    Checking the chain for this reference every 8 seconds, for up to 3 minutes…
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
