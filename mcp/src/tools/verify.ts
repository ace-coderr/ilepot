/**
 * verify_pot: a pot's funded progress against its schedule, read from a
 * public RPC and judged by the site's pure verifier (src/lib/verify.ts via
 * src/solana/rpc.ts). Read-only: nothing is signed or sent.
 */
import { z } from 'zod';
import { MAX_BILL_NGN, MAX_ESCALATION, MAX_MONTHS, todayIso } from '../../../src/lib/bill';
import { mintFor, potProgress } from '../../../src/lib/pot';
import {
  CLUSTERS,
  COMMITMENT_VERSION,
  ENGINE_VERSION,
  explorerAddress,
  formatUnits,
  isAddress,
  memoFor,
  planCommitment,
  type ClusterId,
} from '../../../src/lib/solana-core';
import type { PotSpec } from '../../../src/lib/verify';
import { REPLACED, cleanText } from '../sanitize';
import { ToolError, envelope, envelopeShape, footer, freshSnapshot, isoDate, methodFor, plain, type CallState, type ToolContext } from './common';

/** Most transactions one call reads, one at a time. */
export const MAX_POT_TRANSACTIONS = 200;

const address = z.string().trim().min(32).max(44).refine(isAddress, 'not a Solana address (base58, 32 bytes)');
const digits = z.string().regex(/^[1-9]\d{0,29}$/, 'a positive whole number as a string of digits');
const SIG = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

/** The plan commitment exactly as the Pot page shows it (canonical JSON, parsed). */
const planSchema = z.object({
  version: z.literal(COMMITMENT_VERSION),
  engineVersion: z.literal(ENGINE_VERSION),
  bill: z.object({
    label: z.string().max(80),
    amountNgn: z.number().positive().max(MAX_BILL_NGN),
    dueDate: isoDate,
    escalation: z.number().min(0).max(MAX_ESCALATION),
  }),
  dueDate: isoDate,
  cluster: z.enum(['devnet', 'mainnet']),
  asset: z.enum(['sol', 'usdc']),
  mint: address.nullable(),
  decimals: z.number().int().min(0).max(18),
  monthlyNgn: z.number().int().positive().max(MAX_BILL_NGN),
  priceMicroNgnPerToken: digits,
  instalmentBaseUnits: digits,
  schedule: z.array(isoDate).min(1).max(MAX_MONTHS),
  snapshotGeneratedAt: z.string().min(10).max(40).refine((s) => !Number.isNaN(Date.parse(s)), 'expected an ISO time'),
});

export const verifyPotInput = {
  cluster: z
    .enum(['devnet', 'mainnet'])
    .default('devnet')
    .describe('Cluster to read: devnet (default; IléPot funds pots there with test funds) or mainnet (read-only). Must match the plan.'),
  pot_address: address.describe('The address instalments are paid into.'),
  reference: address.describe('The pot’s reference key (a public key attached to every instalment).'),
  plan: planSchema.describe('The pot’s plan commitment as shown on the Pot page (the canonical JSON, parsed): version, engineVersion, bill, dueDate, cluster, asset, mint, decimals, monthlyNgn, priceMicroNgnPerToken, instalmentBaseUnits, schedule, snapshotGeneratedAt.'),
  expected_hash: z
    .string()
    .regex(/^[0-9a-f]{64}$/, '64 lower-case hex characters')
    .optional()
    .describe('The plan hash shown on the Pot page. If given, the plan must hash to it.'),
};

const baseUnits = z.string().describe('Exact integer amount in base units (lamports or token units).');

export const verifyPotOutput = {
  ...envelopeShape,
  cluster: z.enum(['devnet', 'mainnet']),
  rpc: z.string(),
  potAddress: z.string(),
  reference: z.string(),
  planHash: z.string().describe('sha-256 of the canonical plan JSON, recomputed here.'),
  memoPrefix: z.string(),
  hashMatchesExpected: z.boolean().nullable(),
  asset: z.enum(['sol', 'usdc']),
  mint: z.string().nullable(),
  decimals: z.number(),
  instalmentBaseUnits: baseUnits,
  instalment: z.string(),
  transactionsChecked: z.number(),
  notFound: z.array(z.string()).describe('Signatures the RPC listed but could not return yet: never counted, never called failed.'),
  funded: z.array(z.number()).describe('Instalment numbers funded in full on-chain.'),
  contributions: z.array(
    z.object({
      signature: z.string(),
      instalment: z.number(),
      amountBaseUnits: baseUnits,
      amount: z.string(),
      overBaseUnits: baseUnits,
      slot: z.number(),
      blockTime: z.number().nullable(),
      selfTransfer: z.boolean().describe('The pot paid itself: a valid record, but no funds were set apart.'),
    }),
  ),
  notCounted: z.array(
    z.object({ signature: z.string(), reason: z.string(), instalment: z.number().nullable(), shortfallBaseUnits: baseUnits.nullable() }),
  ),
  schedule: z.array(z.object({ n: z.number(), date: z.string(), funded: z.boolean(), dueNow: z.boolean() })),
  fundedCount: z.number(),
  next: z.object({ n: z.number(), date: z.string(), overdue: z.boolean() }).nullable(),
  totalReceivedBaseUnits: baseUnits,
  totalReceived: z.string(),
  scheduledBaseUnits: baseUnits,
  explorer: z.string(),
  whatTheMemoProves: z.string(),
};

export async function verifyPot(args: z.infer<z.ZodObject<typeof verifyPotInput>>, ctx: ToolContext, call: CallState) {
  const { snap, fresh } = await freshSnapshot(ctx, call);
  const plan = args.plan;
  const cluster = args.cluster as ClusterId;
  if (plan.cluster !== cluster) {
    throw new ToolError(`Wrong cluster: the plan was made for ${plan.cluster}, but cluster is ${cluster}. A pot is checked only on its own cluster.`);
  }
  if (plan.dueDate !== plan.bill.dueDate) throw new ToolError('The plan’s dueDate and bill.dueDate differ, so it is not a plan IléPot wrote.');
  if (args.pot_address === args.reference) throw new ToolError('pot_address and reference are the same key; a pot’s reference is a separate random key.');
  // The mint a pot on this cluster must use (Circle's devnet USDC, the snapshot's verified mainnet USDC, or native SOL).
  let expected: { mint: string | null; decimals: number };
  try {
    expected = mintFor(plan.asset, cluster, snap.mints.mints.find((m) => m.role === 'usdc')?.mint ?? null);
  } catch (e) {
    throw new ToolError((e as Error).message);
  }
  if (plan.mint !== expected.mint || plan.decimals !== expected.decimals) {
    throw new ToolError(
      `The plan's ${plan.asset === 'sol' ? 'asset' : 'mint'} is not the one an IléPot ${plan.asset.toUpperCase()} pot on ${cluster} uses (${expected.mint ?? 'native SOL'}, ${expected.decimals} decimals). Tokens are matched by mint address only.`,
    );
  }

  const { hash } = await planCommitment({
    bill: plan.bill,
    cluster,
    asset: plan.asset,
    mint: plan.mint,
    decimals: plan.decimals,
    monthlyNgn: plan.monthlyNgn,
    priceMicroNgn: BigInt(plan.priceMicroNgnPerToken),
    instalmentBaseUnits: BigInt(plan.instalmentBaseUnits),
    schedule: plan.schedule,
    snapshotGeneratedAt: plan.snapshotGeneratedAt,
  });
  if (args.expected_hash && args.expected_hash !== hash) {
    throw new ToolError(`The plan hashes to ${hash}, not to the expected ${args.expected_hash}. Pass the plan exactly as the Pot page shows it.`);
  }

  const spec: PotSpec = {
    cluster,
    mint: plan.mint,
    decimals: plan.decimals,
    potAddress: args.pot_address,
    reference: args.reference,
    planHash: hash,
    instalments: plan.schedule.length,
    instalmentBaseUnits: BigInt(plan.instalmentBaseUnits),
  };
  let v;
  try {
    v = await ctx.verifyPot(spec);
  } catch (e) {
    throw new ToolError(`Could not read the pot from the public ${cluster} RPC: ${cleanText((e as Error).message, 240)}`);
  }
  const progress = potProgress({ schedule: plan.schedule, instalmentBaseUnits: plan.instalmentBaseUnits }, v, todayIso(ctx.now()));
  const sig = (s: string) => (SIG.test(s) ? s : REPLACED);
  const units = (n: bigint) => formatUnits(n, plan.decimals);
  const unit = plan.asset === 'sol' ? 'SOL' : 'USDC';
  const funding = methodFor(snap).find((s) => s.id === 'funding')!;
  const proves = plain(funding.blocks.find((b) => b.kind === 'p' && b.items[0]!.startsWith('**What the memo proves'))!.items[0]!);
  const caveats = [
    proves,
    ...(cluster === 'devnet' ? ['Devnet tokens have no value.'] : ['Mainnet is read-only here: this tool never signs or sends anything.']),
    ...(v.contributions.some((c) => c.selfTransfer) ? ['At least one counted instalment is a self-transfer: the pot paid itself, so no funds were set apart.'] : []),
    ...(v.notFound.length ? [`${v.notFound.length} signature(s) were listed but not returned by the RPC yet; they are not counted.`] : []),
  ];
  const structured = {
    ...envelope(ctx, fresh, caveats),
    cluster,
    rpc: CLUSTERS[cluster].publicRpc,
    potAddress: args.pot_address,
    reference: args.reference,
    planHash: hash,
    memoPrefix: memoFor(hash, 1).replace(/:1$/, ':<n>'),
    hashMatchesExpected: args.expected_hash ? true : null,
    asset: plan.asset,
    mint: plan.mint,
    decimals: plan.decimals,
    instalmentBaseUnits: plan.instalmentBaseUnits,
    instalment: `${units(spec.instalmentBaseUnits)} ${unit}`,
    transactionsChecked: v.checked,
    notFound: v.notFound.map(sig),
    funded: v.funded,
    contributions: v.contributions.map((c) => ({
      signature: sig(c.signature),
      instalment: c.instalment,
      amountBaseUnits: c.amount.toString(),
      amount: `${units(c.amount)} ${unit}`,
      overBaseUnits: c.over.toString(),
      slot: c.slot,
      blockTime: c.blockTime,
      selfTransfer: c.selfTransfer,
    })),
    notCounted: v.unmatched.map((u) => ({
      signature: sig(u.signature),
      reason: cleanText(u.reason, 300),
      instalment: u.instalment ?? null,
      shortfallBaseUnits: u.shortfall === undefined ? null : u.shortfall.toString(),
    })),
    schedule: progress.rows,
    fundedCount: progress.fundedCount,
    next: progress.next,
    totalReceivedBaseUnits: v.totalReceived.toString(),
    totalReceived: `${units(v.totalReceived)} ${unit}`,
    scheduledBaseUnits: progress.scheduledUnits.toString(),
    explorer: explorerAddress(args.reference, cluster),
    whatTheMemoProves: proves,
  };
  const text = [
    `Pot on ${cluster} (read from ${CLUSTERS[cluster].publicRpc}): plan hash ${hash}${args.expected_hash ? ' (matches the expected hash)' : ''}.`,
    `- Funded ${progress.fundedCount} of ${plan.schedule.length} instalments of ${units(spec.instalmentBaseUnits)} ${unit}${v.funded.length ? ` (instalment ${v.funded.join(', ')})` : ''}; ${units(v.totalReceived)} of ${units(progress.scheduledUnits)} ${unit} scheduled.`,
    progress.next ? `- Next: instalment ${progress.next.n}, dated ${progress.next.date}${progress.next.overdue ? ' (overdue)' : ''}.` : '- Every instalment is funded.',
    `- Transactions checked: ${v.checked}; not counted: ${v.unmatched.length}${v.notFound.length ? `; listed but not returned yet: ${v.notFound.length}` : ''}.`,
    ...v.unmatched.map((u) => `  - ${sig(u.signature).slice(0, 16)}…: ${cleanText(u.reason, 300)}`),
    footer(fresh, caveats),
  ].join('\n');
  return { structured, text };
}
