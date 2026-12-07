import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEVNET_USDC_MINT, type ClusterId } from '../lib/solana-core';
import { useSnapshot } from './data';
import { loadSolana, useSolana } from './solana';

export interface VerifiedToken {
  mint: string;
  symbol: string;
  decimals: number | null;
  /** CoinGecko id for pricing, null when it has no market value (devnet). */
  coinId: string | null;
}

export interface HoldingRow {
  key: string;
  symbol: string;
  mint: string | null;
  amount: bigint;
  decimals: number;
  coinId: string | null;
}

export type HoldingsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ok'; rows: HoldingRow[]; ignored: number; at: number }
  | { status: 'error'; message: string };

/**
 * The mints balances are read for. Mainnet: every verified mint in the
 * snapshot (from CoinGecko's platform addresses, cross-checked on-chain).
 * Devnet: Circle's devnet USDC only. Never matched by symbol.
 */
export function useVerifiedTokens(cluster: ClusterId): VerifiedToken[] {
  const { mints } = useSnapshot();
  return useMemo(() => {
    if (cluster === 'devnet') return [{ mint: DEVNET_USDC_MINT, symbol: 'USDC', decimals: 6, coinId: null }];
    return (mints?.mints ?? []).map((m) => ({ mint: m.mint, symbol: m.symbol, decimals: m.decimals, coinId: m.coinId }));
  }, [cluster, mints]);
}

/** SOL plus verified-mint balances of the connected wallet on the current cluster, read from the chain. */
export function useHoldings(): { state: HoldingsState; retry: () => void } {
  const { cluster, session } = useSolana();
  const tokens = useVerifiedTokens(cluster);
  const address = session?.address ?? null;
  const [state, setState] = useState<HoldingsState>({ status: 'idle' });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!address) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    loadSolana()
      .then((sol) => sol.verifiedHoldings(cluster, address, tokens))
      .then((h) => {
        if (cancelled) return;
        const rows: HoldingRow[] = [
          { key: 'sol', symbol: 'SOL', mint: null, amount: h.sol, decimals: 9, coinId: cluster === 'mainnet' ? 'solana' : null },
          ...tokens.map((t) => {
            const got = h.tokens.find((x) => x.mint === t.mint);
            return {
              key: t.mint,
              symbol: t.symbol,
              mint: t.mint,
              amount: got?.amount ?? 0n,
              decimals: got?.decimals ?? t.decimals ?? 0,
              coinId: t.coinId,
            };
          }),
        ];
        setState({ status: 'ok', rows, ignored: h.ignored, at: Date.now() });
      })
      .catch((e: Error) => {
        if (!cancelled) setState({ status: 'error', message: e.message });
      });
    return () => {
      cancelled = true;
    };
  }, [address, cluster, tokens, tick]);

  const retry = useCallback(() => setTick((t) => t + 1), []);
  return { state, retry };
}
