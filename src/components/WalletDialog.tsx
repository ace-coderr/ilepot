import { useEffect, useRef, useState } from 'react';
import { CLUSTERS, shortAddress } from '../lib/solana-core';
import { loadSolana, useSolana, type WalletSession } from '../app/solana';
import { Notice } from './chart-kit';
import { IconClose, IconExternal, IconWallet } from './Icons';
import { WalletNetworkTip } from './WalletNetworkTip';
import '../styles/solana.css';

/** True when the connected wallet lists the cluster's chain. */
function walletSupports(session: WalletSession, cluster: keyof typeof CLUSTERS): boolean {
  return session.chains.includes(CLUSTERS[cluster].chain);
}

type Found = { status: 'loading' } | { status: 'ok'; wallets: Array<{ name: string; icon: string }> } | { status: 'error'; message: string };

/** Wallet picker and session panel. Lazy: loaded the first time it opens. */
export default function WalletDialog() {
  const { session, connecting, walletError, connect, cancelConnect, disconnect, closeWallet, cluster } = useSolana();
  
  const [found, setFound] = useState<Found>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let off: (() => void) | undefined;
    let cancelled = false;
    setFound({ status: 'loading' });
    loadSolana()
      .then((sol) => {
        if (cancelled) return;
        const read = () => setFound({ status: 'ok', wallets: sol.listWallets().map((w) => ({ name: w.name, icon: w.icon })) });
        read();
        off = sol.onWalletsChanged(read);
      })
      .catch((e: Error) => !cancelled && setFound({ status: 'error', message: e.message }));
    return () => {
      cancelled = true;
      off?.();
    };
  }, [attempt]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeWallet();
      if (e.key === 'Tab' && panel.current) {
        const items = panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus();
    };
  }, [closeWallet]);

  const info = CLUSTERS[cluster];

  return (
    <div className="modal-scrim" onMouseDown={(e) => e.target === e.currentTarget && closeWallet()}>
      <div
        ref={panel}
        className="modal card card-pad stack modal-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="wallet-title"
      >
        <div className="card-title" style={{ marginBottom: 0, alignItems: 'center' }}>
          <h2 id="wallet-title" className="h3" style={{ margin: 0, display: 'flex', gap: 10, alignItems: 'center' }}>
            <IconWallet size={20} /> Wallet
          </h2>
          <button ref={closeBtn} type="button" className="menu-btn" style={{ display: 'inline-flex' }} aria-label="Close wallet panel" onClick={closeWallet}>
            <IconClose />
          </button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          Network: <strong>{info.label}</strong>. IléPot never asks for a recovery phrase or private key, and keeps no record of your
          address beyond this browser tab.
        </p>

        {session ? (
          <div className="stack" style={{ gap: 12 }}>
            <dl className="kv" style={{ padding: 0 }}>
              <dt>Wallet</dt>
              <dd>{session.name}</dd>
              <dt>Account</dt>
              <dd className="mono">{shortAddress(session.address)}</dd>
              <dt>Network</dt>
              <dd>{info.label}</dd>
            </dl>
            <WalletNetworkTip cluster={cluster} wallet={session.name} />
            {!walletSupports(session, cluster) && (
              <Notice kind="warn">
                {session.name} does not list {info.chain} among its networks. Balances are still read from IléPot’s own {cluster} RPC,
                but signing may fail.
              </Notice>
            )}
            <div className="row">
              <button type="button" className="btn btn-sm" onClick={() => void disconnect()}>
                Disconnect
              </button>
            </div>
          </div>
        ) : found.status === 'loading' ? (
          <p className="small muted" role="status">
            Looking for Solana wallets in this browser…
          </p>
        ) : found.status === 'error' ? (
          <div className="stack" style={{ gap: 12 }}>
            <Notice kind="warn">{found.message}</Notice>
            <div className="row">
              <button type="button" className="btn btn-sm" onClick={() => setAttempt((a) => a + 1)}>
                Retry
              </button>
            </div>
          </div>
        ) : found.wallets.length === 0 ? (
          <div className="stack" style={{ gap: 12 }}>
            <Notice kind="warn">No Solana wallet was found in this browser.</Notice>
            <ol className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
              <li>Install a Solana wallet browser extension that supports the Wallet Standard (current Solana wallets do).</li>
              <li>Switch it to devnet to try funding with test funds (in Phantom: Settings → Developer Settings → Testnet Mode).</li>
              <li>Reload this page, then press Connect wallet again.</li>
            </ol>
            <p className="small" style={{ margin: 0 }}>
              <a className="link" href="https://solana.com/solana-wallets" target="_blank" rel="noreferrer">
                Solana wallets on solana.com <IconExternal size={14} />
              </a>
            </p>
            <p className="small muted" style={{ margin: 0 }}>
              On a phone, you can still fund a pot by scanning its Solana Pay QR code with a wallet app.
            </p>
          </div>
        ) : (
          <ul className="wallet-list" aria-label="Wallets found in this browser">
            {found.wallets.map((w) => (
              <li key={w.name}>
                <button
                  type="button"
                  className="btn wallet-option"
                  disabled={connecting !== null}
                  aria-label={`Connect ${w.name}`}
                  onClick={() => void connect(w.name, w.icon).then((ok) => ok && closeWallet())}
                >
                  <img src={w.icon} alt="" width={24} height={24} />
                  <span>{w.name}</span>
                  <span className="faint small">{connecting === w.name ? 'Approve in your wallet…' : 'Connect'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {connecting && !session && (
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <p className="small muted" style={{ margin: 0, flex: 1 }}>
              Waiting for {connecting}. If its window did not open, click the {connecting} icon in your browser toolbar.
            </p>
            <button type="button" className="btn btn-sm" onClick={cancelConnect}>
              Cancel
            </button>
          </div>
        )}
        <div aria-live="polite">{walletError && !session && <Notice kind="warn">{walletError}</Notice>}</div>
      </div>
    </div>
  );
}
