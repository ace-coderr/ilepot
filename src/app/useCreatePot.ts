import { useCallback } from 'react';
import type { SavedPlan } from '../lib/bill';
import { createPot, fundingAssetFor, type Pot } from '../lib/pot';
import type { ClusterId } from '../lib/solana-core';
import { useSnapshot } from './data';
import { fundingEnabled, useSolana } from './solana';
import { savePot } from './pots';

/**
 * Turns a saved USDC or SOL plan into a pot: computes the commitment over the
 * plan at the current snapshot price and draws a fresh reference key. Pots
 * are created on devnet while mainnet funding is off.
 */
export function useCreatePot(): (plan: SavedPlan) => Promise<{ ok: true; pot: Pot } | { ok: false; message: string }> {
  const snap = useSnapshot();
  const { cluster, session } = useSolana();
  return useCallback(
    async (plan: SavedPlan) => {
      const f = fundingAssetFor(plan.asset);
      if (!f.asset) return { ok: false, message: f.reason };
      const price = snap.prices?.prices[f.coinId]?.ngn;
      if (!price || !snap.generatedAt) return { ok: false, message: 'The price snapshot is not loaded, so the instalment cannot be converted to token units yet.' };
      const potCluster: ClusterId = fundingEnabled(cluster) ? cluster : 'devnet';
      const usdc = snap.mints?.mints.find((m) => m.role === 'usdc')?.mint ?? null;
      try {
        const pot = await createPot({
          plan,
          cluster: potCluster,
          asset: f.asset,
          ngnPerToken: price,
          snapshotGeneratedAt: snap.generatedAt,
          mainnetUsdcMint: usdc,
          potAddress: session?.address ?? null,
        });
        if (!savePot(pot)) return { ok: false, message: 'This browser would not store the pot (private mode or storage turned off).' };
        return { ok: true, pot };
      } catch (e) {
        return { ok: false, message: (e as Error).message };
      }
    },
    [snap.prices, snap.generatedAt, snap.mints, cluster, session?.address],
  );
}
