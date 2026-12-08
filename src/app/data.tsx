import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadHistory, loadManifest, loadMints, loadPools, loadPrices, toSeries } from '../data/loaders';
import { HISTORY_COINS, type HistoryFile, type ManifestFile, type MintsFile, type PoolsFile, type PricesFile } from '../data/schemas';
import type { PricePoint } from '../engine';
import { mintDepths, type MintDepth } from '../lib/derive';
import type { MarketAsset } from '../lib/scenario';

export interface Snapshot {
  loading: boolean;
  manifest: ManifestFile | null;
  prices: PricesFile | null;
  mints: MintsFile | null;
  pools: PoolsFile | null;
  depths: MintDepth[];
  history: Partial<Record<MarketAsset, HistoryFile>>;
  series: Partial<Record<MarketAsset, PricePoint[]>>;
  /** Honest, user-facing load problems (one per file that failed). */
  errors: string[];
  /** When the live snapshot was generated (falls back to the newest history file). */
  generatedAt: string | null;
  /** Loads every snapshot file again (after a network error or timeout). */
  retry: () => void;
}

const empty: Snapshot = {
  loading: true,
  manifest: null,
  prices: null,
  mints: null,
  pools: null,
  depths: [],
  history: {},
  series: {},
  errors: [],
  generatedAt: null,
  retry: () => {},
};

const Ctx = createContext<Snapshot>(empty);

const BASE = import.meta.env.BASE_URL;

function settle<T>(p: Promise<T>, label: string, errors: string[]): Promise<T | null> {
  return p.catch((e: Error) => {
    errors.push(`${label}: ${e.message}`);
    return null;
  });
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  const retry = useMemo(() => () => setAttempt((a) => a + 1), []);
  const [snap, setSnap] = useState<Snapshot>({ ...empty, retry });
  useEffect(() => {
    let cancelled = false;
    if (attempt > 0) setSnap((s) => ({ ...s, loading: true }));
    const errors: string[] = [];
    void Promise.all([
      settle(loadManifest(BASE), 'Snapshot manifest', errors),
      settle(loadPrices(BASE), 'Current prices', errors),
      settle(loadMints(BASE), 'Verified mints', errors),
      settle(loadPools(BASE), 'Pool depth', errors),
      Promise.all(HISTORY_COINS.map((id) => settle(loadHistory(BASE, id), `NGN history for ${id}`, errors))),
    ]).then(([manifest, prices, mints, pools, histories]) => {
      if (cancelled) return;
      const history: Snapshot['history'] = {};
      const series: Snapshot['series'] = {};
      histories.forEach((h, i) => {
        if (!h) return;
        const id = HISTORY_COINS[i] as MarketAsset;
        history[id] = h;
        series[id] = toSeries(h);
      });
      const newestHistory = histories
        .filter((h): h is HistoryFile => h !== null)
        .map((h) => h.generatedAt)
        .sort()
        .at(-1);
      setSnap({
        loading: false,
        manifest,
        prices,
        mints,
        pools,
        depths: pools ? mintDepths(pools) : [],
        history,
        series,
        errors,
        generatedAt: manifest?.generatedAt ?? newestHistory ?? null,
        retry,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [attempt, retry]);
  return <Ctx.Provider value={snap}>{children}</Ctx.Provider>;
}

export function useSnapshot(): Snapshot {
  return useContext(Ctx);
}

/** Re-renders every minute so "x min ago" stays honest. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function useDepthsByRole() {
  const { depths } = useSnapshot();
  return useMemo(
    () => ({
      gold: depths.filter((d) => d.role === 'gold'),
      sol: depths.find((d) => d.role === 'sol') ?? null,
    }),
    [depths],
  );
}
