import { Connection, PublicKey, type ConnectionConfig, type ParsedTransactionWithMeta } from '@solana/web3.js';
import { CLUSTERS, rpcUrlFor, type ClusterId } from '../lib/solana-core';
import { verifyContributions, type ObservedTx, type PotSpec, type Verification } from '../lib/verify';
import { normalizeParsedTx, type ParsedTxLike } from './normalize';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from './token';

/** Public RPC overrides from the build environment. Keyed URLs are refused by rpcUrlFor. */
const OVERRIDES: Record<ClusterId, string | undefined> = { devnet: undefined, mainnet: undefined };
const conns = new Map<ClusterId, Connection>();
/** Fetch used for RPC calls when set (the MCP server passes one with a host allowlist, a timeout and a size cap). */
let rpcFetch: typeof fetch | undefined;

/** Set public RPC overrides (the app passes VITE_SOLANA_RPC_*). Keyed URLs are ignored by rpcUrlFor. */
export function configureRpc(o: Partial<Record<ClusterId, string | undefined>>): void {
  Object.assign(OVERRIDES, o);
  conns.clear();
}

/** Sets the fetch the RPC connections use (undefined: web3.js's default, the global fetch). */
export function configureRpcFetch(f: typeof fetch | undefined): void {
  rpcFetch = f;
  conns.clear();
}

export function rpcEndpoint(cluster: ClusterId): string {
  return rpcUrlFor(cluster, OVERRIDES[cluster]);
}
export function connectionFor(cluster: ClusterId): Connection {
  let c = conns.get(cluster);
  if (!c) {
    c = new Connection(rpcEndpoint(cluster), {
      commitment: 'confirmed',
      disableRetryOnRateLimit: true,
      ...(rpcFetch ? { fetch: rpcFetch as unknown as ConnectionConfig['fetch'] } : {}),
    });
    conns.set(cluster, c);
  }
  return c;
}

export class RpcUnreachable extends Error {
  constructor(cluster: ClusterId, cause: string) {
    super(`The public ${cluster} RPC is unreachable from this page (${cause}). Retry in a moment.`);
  }
}

/** A short, readable cause for an RPC failure (the raw JSON-RPC body is not shown). */
export function rpcFailure(message: string): string {
  if (/\b403\b/.test(message)) return 'HTTP 403: it refuses requests from web pages';
  if (/\b429\b/.test(message)) return 'HTTP 429: rate-limited';
  if (/timed out/.test(message)) return message;
  if (/fetch|network|Failed to/i.test(message)) return 'network error or blocked by the browser';
  return message.slice(0, 80);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timed out after ${ms / 1000}s`)), ms))]);
}

/** Confirms the RPC answers and really serves the expected cluster (by genesis hash). */
export async function checkCluster(cluster: ClusterId): Promise<string> {
  let gh: string;
  try {
    gh = await withTimeout(connectionFor(cluster).getGenesisHash(), 12_000);
  } catch (e) {
    throw new RpcUnreachable(cluster, rpcFailure((e as Error).message));
  }
  if (gh !== CLUSTERS[cluster].genesisHash) throw new Error(`The ${cluster} RPC reports a different cluster (genesis hash mismatch).`);
  return gh;
}

/**
 * Funded progress from the chain: every signature that touched the pot's
 * reference key, fetched and run through the verifier. Nothing local counts.
 */
/** True for an RPC rate-limit answer (HTTP 429 or the "Too many requests" JSON-RPC error). */
export function isRateLimited(message: string): boolean {
  return /\b429\b|too many requests/i.test(message);
}

/**
 * Runs an RPC call, retrying only when the public RPC rate-limits it, with
 * exponential backoff (1 s, 2 s, 4 s, 8 s, 16 s). Any other error is thrown at once.
 */
export async function withRateLimitRetry<T>(call: () => Promise<T>, waits: readonly number[] = [1000, 2000, 4000, 8000, 16000]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      const wait = waits[attempt];
      if (wait === undefined || !isRateLimited((e as Error).message)) throw e;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

/**
 * Funded progress from the chain: every signature that touched the pot's
 * reference key, fetched one at a time (the public RPC rate-limits batched
 * fetches) and run through the verifier. Nothing local counts. A signature the
 * RPC lists but cannot return yet is reported in `notFound`, never counted and
 * never called failed.
 */
/** The verifier's result, plus the transactions it read (so callers never need to fetch them again). */
export type PotVerification = Verification & { checked: number; notFound: string[]; observed: ObservedTx[] };

export async function verifyPot(spec: PotSpec, opts: { maxTransactions?: number } = {}): Promise<PotVerification> {
  const conn = connectionFor(spec.cluster);
  const genesis = await checkCluster(spec.cluster);
  const sigs = await withRateLimitRetry(() =>
    withTimeout(conn.getSignaturesForAddress(new PublicKey(spec.reference), { limit: 1000 }, 'confirmed'), 20_000),
  );
  // A caller can bound the one-at-a-time reads (the MCP server does: a busy address passed as a reference would
  // otherwise mean a thousand sequential RPC calls).
  if (opts.maxTransactions !== undefined && sigs.length > opts.maxTransactions) {
    throw new Error(`The reference key has ${sigs.length >= 1000 ? 'at least 1000' : sigs.length} transactions, more than the ${opts.maxTransactions} this check reads one at a time. A pot's reference is touched only by its own instalments.`);
  }
  const observed: ObservedTx[] = [];
  const notFound: string[] = [];
  for (const { signature } of sigs) {
    const p: ParsedTransactionWithMeta | null = await withRateLimitRetry(() =>
      withTimeout(conn.getParsedTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }), 20_000),
    );
    if (p) observed.push(normalizeParsedTx(p as unknown as ParsedTxLike, genesis));
    else notFound.push(signature);
  }
  return { ...verifyContributions(spec, observed), checked: observed.length, notFound, observed };
}

export interface Holding {
  mint: string | null;
  amount: bigint;
  decimals: number;
}

type ParsedTokenData = { parsed?: { info?: { mint?: string; tokenAmount?: { amount: string; decimals: number } } } };

/**
 * Sums token accounts by verified mint address. Anything else, including a
 * token that copies a verified symbol or name, is only counted as "ignored"
 * (when it has a balance). Pure, so it is unit-tested.
 */
export function pickVerified(
  accounts: ReadonlyArray<unknown>,
  verifiedMints: ReadonlyArray<{ mint: string }>,
): { tokens: Holding[]; ignored: number } {
  const want = new Set(verifiedMints.map((m) => m.mint));
  const totals = new Map<string, Holding>();
  let ignored = 0;
  for (const data of accounts) {
    const info = (data as ParsedTokenData).parsed?.info;
    if (!info?.mint || !info.tokenAmount) continue;
    if (!want.has(info.mint)) {
      if (info.tokenAmount.amount !== '0') ignored++;
      continue;
    }
    const prev = totals.get(info.mint);
    totals.set(info.mint, {
      mint: info.mint,
      decimals: info.tokenAmount.decimals,
      amount: (prev?.amount ?? 0n) + BigInt(info.tokenAmount.amount),
    });
  }
  return { tokens: [...totals.values()], ignored };
}

/**
 * SOL plus balances of the given verified mints only, across both the Token
 * and Token-2022 programs. Tokens are matched by mint address; any other
 * token (including lookalikes using the same symbol) is counted only as
 * "ignored".
 */
export async function verifiedHoldings(
  cluster: ClusterId,
  owner: string,
  verifiedMints: ReadonlyArray<{ mint: string; decimals: number | null }>,
): Promise<{ sol: bigint; tokens: Holding[]; ignored: number }> {
  const conn = connectionFor(cluster);
  await checkCluster(cluster);
  const pk = new PublicKey(owner);
  const [sol, classic, t22] = await Promise.all([
    withRateLimitRetry(() => withTimeout(conn.getBalance(pk, 'confirmed'), 15_000)),
    withRateLimitRetry(() => withTimeout(conn.getParsedTokenAccountsByOwner(pk, { programId: TOKEN_PROGRAM_ID }, 'confirmed'), 20_000)),
    withRateLimitRetry(() => withTimeout(conn.getParsedTokenAccountsByOwner(pk, { programId: TOKEN_2022_PROGRAM_ID }, 'confirmed'), 20_000)),
  ]);
  const { tokens, ignored } = pickVerified([...classic.value, ...t22.value].map((a) => a.account.data), verifiedMints);
  return { sol: BigInt(sol), tokens, ignored };
}
