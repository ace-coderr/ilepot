/**
 * The network pill and wallet button. A small lazy chunk, so the landing
 * bundle carries only a same-size placeholder until it loads.
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconWallet } from '../components/Icons';
import { CLUSTERS, shortAddress, type ClusterId } from '../lib/solana-core';
import { useSolana } from './solana';

const CLUSTER_SHORT: Record<ClusterId, string> = { devnet: 'Devnet', mainnet: 'Mainnet' };

/** Always-visible network pill. Devnet funds have no value; mainnet is read-only in this build. */
function ClusterPill() {
  const { cluster, setCluster } = useSolana();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const pick = (c: ClusterId) => {
    setCluster(c);
    setOpen(false);
    btn.current?.focus();
  };
  return (
    <div className="cluster-wrap" ref={wrap}>
      <button
        ref={btn}
        type="button"
        className="cluster-pill"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Network: ${CLUSTERS[cluster].label}. Change network`}
        title={CLUSTERS[cluster].label}
        onClick={() => setOpen((o) => !o)}
      >
        <span className={`cluster-dot${cluster === 'devnet' ? ' cluster-dot-test' : ''}`} aria-hidden="true" />
        {CLUSTER_SHORT[cluster]}
      </button>
      {open && (
        <div className="cluster-menu card" role="group" aria-label="Network">
          {(['devnet', 'mainnet'] as const).map((c) => (
            <button key={c} type="button" className="cluster-option" aria-pressed={cluster === c} onClick={() => pick(c)}>
              <strong>{CLUSTER_SHORT[c]}</strong>
              <span className="small muted">{c === 'devnet' ? 'Test funds, no value. Funding on.' : 'Real assets. Read-only: balances and exit checks.'}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function WalletPill({ full = false }: { full?: boolean }) {
  const { session, openWallet, connecting } = useSolana();
  return (
    <button
      type="button"
      className={`btn btn-sm ${session ? '' : 'btn-primary'}`}
      style={full ? { width: '100%', justifyContent: 'center' } : undefined}
      aria-haspopup="dialog"
      onClick={openWallet}
    >
      <IconWallet size={16} />
      {session ? <span className="mono">{shortAddress(session.address)}</span> : connecting ? 'Connecting…' : 'Connect wallet'}
    </button>
  );
}

const WalletDialog = lazy(() => import('../components/WalletDialog'));

/** Hosts the wallet dialog. Rendered with the always-visible network pill, into document.body. */
function WalletHost() {
  const { walletOpen } = useSolana();
  if (!walletOpen) return null;
  return createPortal(
    <Suspense fallback={null}>
      <WalletDialog />
    </Suspense>,
    document.body,
  );
}

export default function NetworkControls({ part }: { part: 'cluster' | 'wallet' | 'menu' }) {
  if (part === 'cluster') {
    return (
      <>
        <ClusterPill />
        <WalletHost />
      </>
    );
  }
  return <WalletPill full={part === 'menu'} />;
}
