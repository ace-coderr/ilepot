/**
 * Reduces a jsonParsed transaction (getParsedTransaction) to the facts the
 * verifier checks. Pure: takes plain JSON, so it is tested with recorded
 * transaction shapes and used unchanged by the e2e script.
 */
import type { ObservedTx } from '../lib/verify';

/** The subset of ParsedTransactionWithMeta used here, typed loosely so plain JSON fixtures fit. */
export interface ParsedTxLike {
  slot: number;
  blockTime?: number | null;
  meta: {
    err: unknown;
    preTokenBalances?: Array<{ accountIndex: number; mint: string; owner?: string }> | null;
    postTokenBalances?: Array<{ accountIndex: number; mint: string; owner?: string }> | null;
    innerInstructions?: Array<{ instructions: ParsedIx[] }> | null;
    logMessages?: string[] | null;
  } | null;
  transaction: {
    signatures: string[];
    message: {
      accountKeys: Array<{ pubkey: { toString(): string } | string }>;
      instructions: ParsedIx[];
    };
  };
}

type ParsedIx = {
  program?: string;
  programId: { toString(): string } | string;
  parsed?: unknown;
};

const MEMO_PROGRAMS = new Set(['MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', 'Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo']);
const TOKEN_PROGRAMS = new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']);
const SYSTEM_PROGRAM = '11111111111111111111111111111111';

const str = (k: { toString(): string } | string) => (typeof k === 'string' ? k : k.toString());

export function normalizeParsedTx(tx: ParsedTxLike, genesisHash: string): ObservedTx {
  const keys = tx.transaction.message.accountKeys.map((k) => str(k.pubkey));
  const tokenAccounts = new Map<string, { mint: string; owner: string | null }>();
  for (const b of [...(tx.meta?.preTokenBalances ?? []), ...(tx.meta?.postTokenBalances ?? [])]) {
    const addr = keys[b.accountIndex];
    if (addr) tokenAccounts.set(addr, { mint: b.mint, owner: b.owner ?? null });
  }
  const all: ParsedIx[] = [...tx.transaction.message.instructions, ...(tx.meta?.innerInstructions ?? []).flatMap((i) => i.instructions)];
  const memos: string[] = [];
  const transfers: ObservedTx['transfers'] = [];
  for (const ix of all) {
    const pid = str(ix.programId);
    const parsed = ix.parsed as { type?: string; info?: Record<string, unknown> } | string | undefined;
    if (MEMO_PROGRAMS.has(pid)) {
      if (typeof parsed === 'string') memos.push(parsed);
      continue;
    }
    if (!parsed || typeof parsed === 'string' || !parsed.info) continue;
    const info = parsed.info;
    if (pid === SYSTEM_PROGRAM && (parsed.type === 'transfer' || parsed.type === 'transferWithSeed')) {
      transfers.push({ mint: null, to: String(info.destination), amount: BigInt(String(info.lamports)) });
    } else if (TOKEN_PROGRAMS.has(pid) && (parsed.type === 'transfer' || parsed.type === 'transferChecked')) {
      const dest = String(info.destination);
      const acct = tokenAccounts.get(dest);
      const mint = typeof info.mint === 'string' ? info.mint : (acct?.mint ?? null);
      const amount =
        parsed.type === 'transferChecked'
          ? BigInt(String((info.tokenAmount as { amount: string }).amount))
          : BigInt(String(info.amount));
      // An SPL transfer whose mint cannot be established is never counted.
      if (mint) transfers.push({ mint, to: acct?.owner ?? null, amount });
    }
  }
  const err = tx.meta?.err ?? null;
  return {
    signature: tx.transaction.signatures[0]!,
    genesisHash,
    slot: tx.slot,
    blockTime: tx.blockTime ?? null,
    ok: tx.meta !== null && err === null,
    errorText: err === null ? undefined : JSON.stringify(err),
    accountKeys: keys,
    memos,
    transfers,
  };
}
