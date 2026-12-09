import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { AnimatePresence, m } from 'motion/react';
import { IconClose, IconExternal, IconMenu, Wordmark } from '../components/Icons';
import { COINGECKO_URL, FEATURES, REPO_URL } from './features';
import { EASE, useCursorGlow, useMotionPref } from './motion';
import { useNow, useSnapshot } from './data';
import { formatAge } from '../lib/format';

export const NAV = [
  { to: '/bill', label: 'Bill' },
  { to: '/history', label: 'History' },
  { to: '/plan', label: 'Plan' },
  { to: '/pot', label: 'Pot' },
  { to: '/exit', label: 'Exit' },
  { to: '/method', label: 'Method' },
] as const;

const NetworkControls = lazy(() => import('./NetworkControls'));

/** Shown until the small network-controls chunk loads: same size, same label, no behaviour. */
function NetworkFallback({ part }: { part: 'cluster' | 'wallet' | 'menu' }) {
  if (part === 'cluster') {
    let cluster = 'devnet';
    try {
      if (window.localStorage.getItem('ilepot:cluster:v1') === '"mainnet"') cluster = 'mainnet';
    } catch {
      /* storage unavailable: devnet */
    }
    return (
      <span className="cluster-pill" aria-hidden="true">
        <span className={`cluster-dot${cluster === 'devnet' ? ' cluster-dot-test' : ''}`} />
        {cluster === 'devnet' ? 'Devnet' : 'Mainnet'}
      </span>
    );
  }
  return null;
}

function Net({ part }: { part: 'cluster' | 'wallet' | 'menu' }) {
  return (
    <Suspense fallback={<NetworkFallback part={part} />}>
      <NetworkControls part={part} />
    </Suspense>
  );
}

function NavPill({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { pathname } = useLocation();
  const { soft } = useMotionPref();
  const listRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ x: number; w: number } | null>(null);

  const measure = useCallback(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active) return setBox(null);
    setBox({ x: active.offsetLeft, w: active.offsetWidth });
  }, []);
  useLayoutEffect(measure, [pathname, measure]);
  useEffect(() => {
    window.addEventListener('resize', measure);
    void document.fonts?.ready.then(measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  return (
    <div className="nav-wrap">
      <nav className="nav" aria-label="Main">
        <Link to="/" className="brand" aria-label="IléPot home">
          <Wordmark size={26} />
        </Link>
        <div className="nav-links" ref={listRef}>
          {box && (
            <m.span
              className="nav-indicator"
              aria-hidden="true"
              initial={false}
              animate={{ x: box.x, width: box.w }}
              transition={soft ? { type: 'tween', duration: 0.18, ease: EASE } : { type: 'spring', stiffness: 420, damping: 36 }}
            />
          )}
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className="nav-link">
              {n.label}
            </NavLink>
          ))}
        </div>
        <div className="nav-right">
          {FEATURES.wallet && <Net part="cluster" />}
          {FEATURES.wallet && (
            <span className="wallet-slot">
              <Net part="wallet" />
            </span>
          )}
          <button type="button" className="menu-btn" aria-label="Open menu" aria-haspopup="dialog" onClick={onOpenMenu}>
            <IconMenu />
          </button>
        </div>
      </nav>
    </div>
  );
}

function MobileMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { soft } = useMotionPref();
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panelRef.current) {
        // keep focus inside the dialog
        const items = panelRef.current.querySelectorAll<HTMLElement>('a, button');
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
      // give focus back to the button that opened the menu
      if (opener?.isConnected) opener.focus();
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <m.div
          ref={panelRef}
          className="mobile-menu"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: soft ? 0.18 : 0.25 }}
        >
          <div className="mobile-menu-head">
            <Link to="/" className="brand" onClick={onClose}>
              <Wordmark size={26} />
            </Link>
            <button ref={closeRef} type="button" className="menu-btn" style={{ display: 'inline-flex' }} aria-label="Close menu" onClick={onClose}>
              <IconClose />
            </button>
          </div>
          <nav aria-label="Main">
            {NAV.map((n, i) => (
              <m.div
                key={n.to}
                initial={{ opacity: 0, y: soft ? 4 : 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: soft ? 0.25 : 0.4, ease: EASE, delay: (soft ? 0.02 : 0.04) * i }}
              >
                <NavLink to={n.to} onClick={onClose}>
                  {n.label}
                  <span aria-hidden="true" className="faint mono small">
                    0{i + 1}
                  </span>
                </NavLink>
              </m.div>
            ))}
          </nav>
          {FEATURES.wallet && (
            <div style={{ marginTop: 'auto', paddingTop: 32 }} onClick={onClose}>
              <Net part="menu" />
            </div>
          )}
        </m.div>
      )}
    </AnimatePresence>
  );
}

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      <span>{children}</span>
      <IconExternal size={13} />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function Footer() {
  const { generatedAt } = useSnapshot();
  const now = useNow();
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-brand">
            <Wordmark size={28} />
            <p>A naira bill planner on Solana, tested on real NGN price history.</p>
          </div>
          <nav className="footer-col footer-pages" aria-label="Pages">
            <h2>Pages</h2>
            <ul>
              {NAV.map((n) => (
                <li key={n.to}>
                  <Link to={n.to}>{n.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="footer-col">
            <h2>Evidence</h2>
            <ul>
              <li>
                <Link to="/method#limits">Known limits</Link>
              </li>
              <li>
                <Ext href={`${REPO_URL}/blob/main/docs/verification.md`}>Data verification</Ext>
              </li>
              <li>
                <Ext href={`${REPO_URL}/blob/main/docs/devnet-proof.md`}>Devnet proof</Ext>
              </li>
              <li>
                <Ext href={`${REPO_URL}/blob/main/docs/audit.md`}>Audit</Ext>
              </li>
            </ul>
          </div>
          <div className="footer-col">
            <h2>Sources</h2>
            <ul>
              <li>
                <Ext href={COINGECKO_URL}>CoinGecko API</Ext>
              </li>
              <li>
                <Ext href="https://docs.coingecko.com/reference/onchain-introduction">CoinGecko onchain</Ext>
              </li>
              <li>
                <Ext href="https://solana.com">Solana</Ext>
              </li>
              <li>
                <Ext href={REPO_URL}>Source code</Ext>
              </li>
              <li>
                <Ext href={`${REPO_URL}/blob/main/docs/mcp.md`}>MCP server</Ext>
              </li>
            </ul>
          </div>
        </div>
        <div className="footer-base">
          <p>
            Backtests show what would have happened, not what will. Crypto assets, tokenized gold and the naira can all lose
            value. Not financial advice.
          </p>
          <p className="footer-source">
            <a className="link" href={COINGECKO_URL} target="_blank" rel="noreferrer">
              Data provided by CoinGecko
            </a>
            {generatedAt ? <span> · Snapshot {formatAge(generatedAt, now)}</span> : null}
          </p>
        </div>
      </div>
    </footer>
  );
}

/** Page skeleton while a route's code loads (route chunks are also prefetched when the browser is idle). */
export function PageFallback() {
  return (
    <div className="page container page-skeleton" role="status" aria-live="polite">
      <span className="sr-only">Loading page</span>
      <div className="sk sk-kicker" />
      <div className="sk sk-title" />
      <div className="sk sk-line" />
      <div className="sk sk-card" />
    </div>
  );
}

/**
 * A lazy chunk that fails to load (offline, or a new deploy replaced its file)
 * must not leave a blank page or an endless skeleton: say so and offer a reload,
 * which fetches the current version.
 */
export class ChunkBoundary extends Component<{ children: ReactNode; label?: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card card-pad stack notice-card" role="alert">
        <strong>{this.props.label ?? 'This part of the page'} did not load.</strong>
        <span className="muted small">The network dropped, or a newer version of IléPot was published. Reloading fetches the current files.</span>
        <button type="button" className="btn btn-sm" style={{ justifySelf: 'start' }} onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}

/** One notice for snapshot files that failed or timed out, with a retry. */
function SnapshotNotice() {
  const { loading, errors, retry } = useSnapshot();
  if (loading || errors.length === 0) return null;
  const first = errors[0] ?? '';
  const http = /HTTP (\d+)/.exec(first);
  const why = /timed out/.test(first)
    ? 'the request timed out'
    : http
      ? `the server answered HTTP ${http[1]}`
      : /network|fetch/i.test(first)
        ? 'a network error'
        : 'a file failed its checks';
  return (
    <div className="snapshot-notice" role="alert" title={errors.join('\n')}>
      <span>
        <strong>{errors.length === 1 ? 'One snapshot file' : `${errors.length} snapshot files`} did not load</strong>{' '}
        <span className="muted">({why}). Figures that need them are hidden, not guessed.</span>
      </span>
      <button type="button" className="btn btn-sm" onClick={retry}>
        Retry
      </button>
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  const { soft } = useMotionPref();
  useCursorGlow();

  useEffect(() => {
    // New page: start at the top, or at the requested section.
    const id = location.hash.replace(/^#/, '');
    if (id) {
      const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: soft ? 'auto' : 'smooth' }), 120);
      return () => clearTimeout(t);
    }
    window.scrollTo({ top: 0, behavior: 'instant' }); // 'auto' would follow the CSS smooth scroll and stop short when the old page unmounts
  }, [location.pathname, location.hash, soft]);

  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
        Skip to content
      </a>
      <NavPill onOpenMenu={() => setMenu(true)} />
      <MobileMenu open={menu} onClose={() => setMenu(false)} />
      <main id="main" tabIndex={-1} style={{ outline: 'none' }}>
        <SnapshotNotice />
        {/* No initial={false} here: it would also cancel every first-load animation inside the page. */}
        <AnimatePresence mode="wait">
          <m.div
            key={location.pathname}
            initial={{ opacity: 0, y: soft ? 0 : 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: soft ? 0 : -8 }}
            transition={{ duration: soft ? 0.2 : 0.35, ease: EASE }}
          >
            <ChunkBoundary key={location.pathname} label="This page">
              <Suspense fallback={<PageFallback />}>{children}</Suspense>
            </ChunkBoundary>
          </m.div>
        </AnimatePresence>
      </main>
      <Footer />
    </>
  );
}
