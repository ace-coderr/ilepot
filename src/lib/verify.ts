/**
 * The contribution verifier: the core of a pot. Funded progress is derived
 * only from on-chain transactions, and a transaction counts as an instalment
 * only if every check below passes. Pure and synchronous, so it is unit-tested
 * against hand-built transactions and run unchanged by the devnet e2e script.
 */
import { CLUSTERS, formatUnits, parseMemo, type ClusterId } from './solana-core';

/** A transaction reduced to the facts the verifier needs (see src/solana/normalize.ts). */
export interface ObservedTx {
  signature: string;
  /** Genesis hash of the cluster the transaction was fetched from. */
  genesisHash: string;
  slot: number;
  blockTime: number | null;
  /** meta.err === null */
  ok: boolean;
  errorText?: string;
  /** Every account key in the message (static keys plus loaded addresses). */
  accountKeys: string[];
  /** Memo strings from Memo program instructions. */
  memos: string[];
  /** Value transfers. For SPL tokens, `to` is the OWNER of the destination token account. */
  transfers: Array<{ mint: string | null; to: string | null; amount: bigint }>;
}

export interface PotSpec {
  cluster: ClusterId;
  /** Native SOL when null. */
  mint: string | null;
  decimals: number;
  potAddress: string;
  reference: string;
  planHash: string;
  instalments: number;
  instalmentBaseUnits: bigint;
}

export interface Contribution {
  signature: string;
  instalment: number;
  amount: bigint;
  /** amount − required (≥ 0 for accepted contributions). */
  over: bigint;
  slot: number;
  blockTime: number | null;
  /**
   * The fee payer is the pot address itself: the pot paid itself. It is a
   * valid on-chain record that the amount was held, but no funds were set
   * apart. Shown as such, never hidden.
   */
  selfTransfer: boolean;
}

export interface Unmatched {
  signature: string;
  reason: string;
  /** Present when the payment was short: the shortfall in base units. */
  shortfall?: bigint;
  instalment?: number;
}

export interface Verification {
  contributions: Contribution[];
  unmatched: Unmatched[];
  /** Instalment numbers funded in full. */
  funded: number[];
  totalReceived: bigint;
}

const unit = (mint: string | null) => (mint ? 'token units' : 'lamports');

export function verifyContributions(spec: PotSpec, txs: readonly ObservedTx[]): Verification {
  const expectedGenesis = CLUSTERS[spec.cluster].genesisHash;
  const prefix = spec.planHash.slice(0, 16);
  const seen = new Set<string>();
  const byInstalment = new Map<number, Contribution>();
  const unmatched: Unmatched[] = [];

  // Oldest first, so when an instalment is paid twice the earlier payment is the one counted.
  const ordered = [...txs].sort((a, b) => a.slot - b.slot || (a.signature < b.signature ? -1 : 1));

  for (const tx of ordered) {
    const reject = (reason: string, extra: Partial<Unmatched> = {}) => unmatched.push({ signature: tx.signature, reason, ...extra });

    if (seen.has(tx.signature)) {
      reject('Duplicate signature: already checked, counted at most once.');
      continue;
    }
    seen.add(tx.signature);

    if (tx.genesisHash !== expectedGenesis) {
      reject(`Wrong cluster: this transaction is not on ${spec.cluster}.`);
      continue;
    }
    if (!tx.ok) {
      reject(`Transaction failed on-chain${tx.errorText ? ` (${tx.errorText})` : ''}.`);
      continue;
    }
    if (!tx.accountKeys.includes(spec.reference)) {
      reject("The pot's reference key is not in this transaction.");
      continue;
    }

    const memos = tx.memos.map(parseMemo).filter((m): m is NonNullable<typeof m> => m !== null);
    if (memos.length === 0) {
      reject(tx.memos.length ? 'Memo is not an IléPot instalment memo.' : 'No memo.');
      continue;
    }
    const memo = memos.find((m) => m.prefix === prefix);
    if (!memo) {
      reject('Memo belongs to a different plan (plan hash prefix does not match).');
      continue;
    }
    if (memos.length > 1) {
      reject('More than one IléPot memo in one transaction.');
      continue;
    }
    if (memo.instalment > spec.instalments) {
      reject(`Memo names instalment ${memo.instalment}, but the plan has ${spec.instalments}.`, { instalment: memo.instalment });
      continue;
    }

    const toPot = tx.transfers.filter((t) => t.to === spec.potAddress);
    const right = toPot.filter((t) => t.mint === spec.mint);
    if (right.length === 0) {
      const wrongMint = toPot.length > 0;
      const wrongRecipient = tx.transfers.some((t) => t.mint === spec.mint && t.to !== spec.potAddress);
      reject(
        wrongMint
          ? `Wrong asset: paid ${toPot[0]!.mint ? `mint ${toPot[0]!.mint}` : 'SOL'}, the plan expects ${spec.mint ? `mint ${spec.mint}` : 'SOL'}.`
          : wrongRecipient
            ? 'Wrong recipient: the transfer does not go to the pot address.'
            : 'No transfer to the pot address.',
        { instalment: memo.instalment },
      );
      continue;
    }

    const amount = right.reduce((s, t) => s + t.amount, 0n);
    if (amount < spec.instalmentBaseUnits) {
      const shortfall = spec.instalmentBaseUnits - amount;
      reject(
        `Underpaid: received ${formatUnits(amount, spec.decimals)}, the instalment is ${formatUnits(spec.instalmentBaseUnits, spec.decimals)} (short ${formatUnits(shortfall, spec.decimals)}; exact ${shortfall} ${unit(spec.mint)}).`,
        { shortfall, instalment: memo.instalment },
      );
      continue;
    }

    const prev = byInstalment.get(memo.instalment);
    if (prev) {
      reject(`Instalment ${memo.instalment} is already funded by an earlier transaction.`, { instalment: memo.instalment });
      continue;
    }
    byInstalment.set(memo.instalment, {
      signature: tx.signature,
      instalment: memo.instalment,
      amount,
      over: amount - spec.instalmentBaseUnits,
      slot: tx.slot,
      blockTime: tx.blockTime,
      selfTransfer: tx.accountKeys[0] === spec.potAddress,
    });
  }

  const contributions = [...byInstalment.values()].sort((a, b) => a.instalment - b.instalment);
  return {
    contributions,
    unmatched,
    funded: contributions.map((c) => c.instalment),
    totalReceived: contributions.reduce((s, c) => s + c.amount, 0n),
  };
}
