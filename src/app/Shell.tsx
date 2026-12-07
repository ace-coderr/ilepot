import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  const { reduced } = useMotionPref();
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
              transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 36 }}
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
  const { reduced } = useMotionPref();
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
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduced ? { opacity: 1 } : { opacity: 0 }}
          transition={{ duration: reduced ? 0 : 0.25 }}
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
                initial={reduced ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduced ? 0 : 0.4, ease: EASE, delay: reduced ? 0 : 0.04 * i }}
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

function Footer() {
  const { override, setOverride, reduced } = useMotionPref();
  const { generatedAt } = useSnapshot();
  const now = useNow();
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-brand stack" style={{ alignContent: 'start' }}>
            <Wordmark size={28} />
            <p className="muted small" style={{ maxWidth: '34ch' }}>
              A naira bill planner on Solana, tested on real NGN price history.
            </p>
          </div>
          <div>
            <h2>Product</h2>
            <ul>
              {NAV.slice(0, 5).map((n) => (
                <li key={n.to}>
                  <Link to={n.to}>{n.label}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>Method</h2>
            <ul>
              <li>
                <Link to="/method">How it works</Link>
              </li>
              <li>
                <Link to="/method#limits">Known limits</Link>
              </li>
              <li>
                <a href={`${REPO_URL}/blob/main/docs/verification.md`} target="_blank" rel="noreferrer">
                  Verification report <IconExternal size={14} />
                </a>
              </li>
              <li>
                <a href={`${REPO_URL}/blob/main/docs/audit.md`} target="_blank" rel="noreferrer">
                  Audit report <IconExternal size={14} />
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h2>Data sources</h2>
            <ul>
              <li>
                <a href={COINGECKO_URL} target="_blank" rel="noreferrer">
                  CoinGecko API <IconExternal size={14} />
                </a>
              </li>
              <li>
                <a href="https://docs.coingecko.com/reference/onchain-introduction" target="_blank" rel="noreferrer">
                  CoinGecko onchain DEX data <IconExternal size={14} />
                </a>
              </li>
              <li>
                <a href="https://solana.com" target="_blank" rel="noreferrer">
                  Solana <IconExternal size={14} />
                </a>
              </li>
            </ul>
          </div>
          <div>
            <h2>Repo</h2>
            <ul>
              <li>
                <a href={REPO_URL} target="_blank" rel="noreferrer">
                  Source code <IconExternal size={14} />
                </a>
              </li>
              <li>
                <a href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer">
                  README <IconExternal size={14} />
                </a>
              </li>
              <li>
                <a href={`${REPO_URL}/actions`} target="_blank" rel="noreferrer">
                  Snapshot runs <IconExternal size={14} />
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="footer-base">
          <p>
            <a className="link" href={COINGECKO_URL} target="_blank" rel="noreferrer">
              Data by CoinGecko API
            </a>
            {generatedAt ? ` · Snapshot ${formatAge(generatedAt, now)}` : ''}. Backtests show what would have happened,
            not what will. Crypto assets, tokenized gold and the naira can all lose value. Not financial advice.
          </p>
          <button
            type="button"
            className="btn btn-sm"
            aria-pressed={override === 'reduced'}
            onClick={() => setOverride(override === 'reduced' ? 'system' : 'reduced')}
          >
            {reduced ? 'Motion: reduced' : 'Motion: on'}
          </button>
        </div>
      </div>
    </footer>
  );
}

export function PageFallback() {
  return (
    <div className="loading" role="status">
      Loading…
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  const { reduced } = useMotionPref();
  useCursorGlow();

  useEffect(() => {
    // New page: start at the top, or at the requested section.
    const id = location.hash.replace(/^#/, '');
    if (id) {
      const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }), 120);
      return () => clearTimeout(t);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [location.pathname, location.hash, reduced]);

  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => (e.preventDefault(), document.getElementById('main')?.focus())}>
        Skip to content
      </a>
      <NavPill onOpenMenu={() => setMenu(true)} />
      <MobileMenu open={menu} onClose={() => setMenu(false)} />
      <main id="main" tabIndex={-1} style={{ outline: 'none' }}>
        <AnimatePresence mode="wait" initial={false}>
          <m.div
            key={location.pathname}
            initial={reduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
            transition={{ duration: reduced ? 0 : 0.35, ease: EASE }}
          >
            <Suspense fallback={<PageFallback />}>{children}</Suspense>
          </m.div>
        </AnimatePresence>
      </main>
      <Footer />
    </>
  );
}
