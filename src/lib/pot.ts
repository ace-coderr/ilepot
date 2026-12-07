/**
 * A pot: a saved plan, the address it is paid into, and a random per-plan
 * reference key. No backend and no custom program: the pot lives in this
 * browser, and its funded progress is read back from the chain only.
 */
import { z } from 'zod';
import { contributionDates, newId, type SavedPlan } from './bill';
import { dayNumber } from '../engine/dates';
import {
  DEVNET_USDC_MINT,
  base58Encode,
  isAddress,
  ngnToBaseUnits,
  planCommitment,
  priceMicro,
  type ClusterId,
} from './solana-core';
import type { PotSpec, Verification } from './verify';

export type FundAsset = 'sol' | 'usdc';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const address = z.string().refine(isAddress, 'not a Solana address');
const digits = z.string().regex(/^\d+$/);

export const potSchema = z.object({
  id: z.string().min(1),
  planId: z.string().min(1),
  label: z.string().max(120),
  cluster: z.enum(['devnet', 'mainnet']),
  asset: z.enum(['sol', 'usdc']),
  mint: address.nullable(),
  decimals: z.number().int().min(0).max(18),
  /** Where instalments are paid. Null until the owner sets it on the Pot page. */
  potAddress: address.nullable(),
  /** Random 32-byte public key that tags every instalment of this pot. */
  reference: address,
  /** sha-256 of the canonical plan JSON. */
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  commitmentJson: z.string().min(2),
  monthlyNgn: z.number().positive(),
  priceMicroNgn: digits,
  instalmentBaseUnits: digits,
  schedule: z.array(z.string().regex(ISO)).min(1),
  dueDate: z.string().regex(ISO),
  createdAt: z.string(),
});
export type Pot = z.infer<typeof potSchema>;

export const POTS_KEY = 'ilepot:pots:v1';

/** Which on-chain asset funds a plan, or why it cannot be funded in this build. */
export function fundingAssetFor(planAsset: string): { asset: FundAsset; coinId: 'usd-coin' | 'solana' } | { asset: null; reason: string } {
  if (planAsset === 'usd-coin') return { asset: 'usdc', coinId: 'usd-coin' };
  if (planAsset === 'solana') return { asset: 'sol', coinId: 'solana' };
  if (planAsset === 'ngn-cash') return { asset: null, reason: 'Naira cash is held off-chain, so there is nothing to fund on Solana.' };
  return {
    asset: null,
    reason: 'Gold funding is mainnet-only (devnet has no tokenized gold) and mainnet funding is not enabled in this build.',
  };
}

/** The mint a pot on `cluster` uses for `asset`. Devnet USDC is Circle's devnet mint; mainnet USDC comes from the verified snapshot. */
export function mintFor(asset: FundAsset, cluster: ClusterId, mainnetUsdcMint: string | null): { mint: string | null; decimals: number } {
  if (asset === 'sol') return { mint: null, decimals: 9 };
  if (cluster === 'devnet') return { mint: DEVNET_USDC_MINT, decimals: 6 };
  if (!mainnetUsdcMint) throw new Error('The verified mainnet USDC mint is not in this snapshot.');
  return { mint: mainnetUsdcMint, decimals: 6 };
}

/** A random 32-byte reference key from the browser's CSPRNG. Nobody signs with it, so only the public bytes exist. */
export function newReference(rand: (b: Uint8Array<ArrayBuffer>) => Uint8Array = (b) => crypto.getRandomValues(b)): string {
  return base58Encode(rand(new Uint8Array(32)));
}

export interface CreatePotInput {
  plan: SavedPlan;
  cluster: ClusterId;
  asset: FundAsset;
  /** NGN per whole token from the snapshot (usd-coin or solana). */
  ngnPerToken: number;
  snapshotGeneratedAt: string;
  mainnetUsdcMint: string | null;
  potAddress?: string | null;
}

export async function createPot(i: CreatePotInput): Promise<Pot> {
  const { mint, decimals } = mintFor(i.asset, i.cluster, i.mainnetUsdcMint);
  const pm = priceMicro(i.ngnPerToken);
  const instalment = ngnToBaseUnits(i.plan.monthlyNgn, pm, decimals);
  const schedule = contributionDates(i.plan.startDate, i.plan.months);
  const { json, hash } = await planCommitment({
    bill: { label: i.plan.bill.label, amountNgn: i.plan.bill.amountNgn, dueDate: i.plan.bill.dueDate, escalation: i.plan.bill.escalation },
    cluster: i.cluster,
    asset: i.asset,
    mint,
    decimals,
    monthlyNgn: i.plan.monthlyNgn,
    priceMicroNgn: pm,
    instalmentBaseUnits: instalment,
    schedule,
    snapshotGeneratedAt: i.snapshotGeneratedAt,
  });
  return {
    id: newId(),
    planId: i.plan.id,
    label: i.plan.bill.label || 'Untitled bill',
    cluster: i.cluster,
    asset: i.asset,
    mint,
    decimals,
    potAddress: i.potAddress && isAddress(i.potAddress) ? i.potAddress : null,
    reference: newReference(),
    hash,
    commitmentJson: json,
    monthlyNgn: i.plan.monthlyNgn,
    priceMicroNgn: pm.toString(),
    instalmentBaseUnits: instalment.toString(),
    schedule,
    dueDate: i.plan.bill.dueDate,
    createdAt: new Date().toISOString(),
  };
}

/** What the verifier checks this pot against. Null until a pot address is set. */
export function potSpec(p: Pot): PotSpec | null {
  if (!p.potAddress) return null;
  return {
    cluster: p.cluster,
    mint: p.mint,
    decimals: p.decimals,
    potAddress: p.potAddress,
    reference: p.reference,
    planHash: p.hash,
    instalments: p.schedule.length,
    instalmentBaseUnits: BigInt(p.instalmentBaseUnits),
  };
}

export interface PotProgress {
  /** Per instalment: funded on-chain, or not (yet). */
  rows: Array<{ n: number; date: string; funded: boolean; dueNow: boolean }>;
  fundedCount: number;
  /** Lowest-numbered unfunded instalment, if any. */
  next: { n: number; date: string; overdue: boolean } | null;
  /** Units the schedule asks for in total. */
  scheduledUnits: bigint;
}

export function potProgress(p: Pick<Pot, 'schedule' | 'instalmentBaseUnits'>, v: Pick<Verification, 'funded'> | null, today: string): PotProgress {
  const funded = new Set(v?.funded ?? []);
  const t = dayNumber(today);
  const rows = p.schedule.map((date, i) => ({ n: i + 1, date, funded: funded.has(i + 1), dueNow: dayNumber(date) <= t }));
  const first = rows.find((r) => !r.funded);
  return {
    rows,
    fundedCount: rows.filter((r) => r.funded).length,
    next: first ? { n: first.n, date: first.date, overdue: dayNumber(first.date) < t } : null,
    scheduledUnits: BigInt(p.instalmentBaseUnits) * BigInt(p.schedule.length),
  };
}
