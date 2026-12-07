import { PublicKey, SystemProgram, Transaction, type Connection, type TransactionInstruction } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, associatedTokenAddress, createAtaIdempotentIx, memoIx, transferCheckedIx } from './token';

export interface InstalmentParams {
  payer: PublicKey;
  pot: PublicKey;
  reference: PublicKey;
  memo: string;
  amount: bigint;
  /** Null for native SOL. */
  mint: PublicKey | null;
  decimals: number;
  tokenProgram?: PublicKey;
}

/**
 * The instructions of one instalment: a memo, then the transfer to the pot
 * with the pot's reference key attached as a read-only, non-signer account
 * (the Solana Pay convention, so the transfer can be found by reference).
 * For SPL tokens the pot's token account is created first if missing.
 */
export function instalmentInstructions(p: InstalmentParams): TransactionInstruction[] {
  const ixs: TransactionInstruction[] = [memoIx(p.memo)];
  let transfer: TransactionInstruction;
  if (!p.mint) {
    if (p.amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('lamport amount too large');
    transfer = SystemProgram.transfer({ fromPubkey: p.payer, toPubkey: p.pot, lamports: Number(p.amount) });
  } else {
    const program = p.tokenProgram ?? TOKEN_PROGRAM_ID;
    const source = associatedTokenAddress(p.payer, p.mint, program);
    const dest = associatedTokenAddress(p.pot, p.mint, program);
    ixs.push(createAtaIdempotentIx(p.payer, dest, p.pot, p.mint, program));
    transfer = transferCheckedIx(source, p.mint, dest, p.payer, p.amount, p.decimals, program);
  }
  transfer.keys.push({ pubkey: p.reference, isSigner: false, isWritable: false });
  ixs.push(transfer);
  return ixs;
}

export async function buildInstalmentTransaction(connection: Connection, p: InstalmentParams) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const tx = new Transaction({ feePayer: p.payer, blockhash, lastValidBlockHeight });
  tx.add(...instalmentInstructions(p));
  return { tx, blockhash, lastValidBlockHeight };
}

/** Which token program owns a mint (classic Token or Token-2022). */
export async function tokenProgramFor(connection: Connection, mint: PublicKey): Promise<PublicKey> {
  const info = await connection.getAccountInfo(mint, 'confirmed');
  if (!info) throw new Error('Mint account not found on this cluster.');
  if (info.owner.equals(TOKEN_PROGRAM_ID)) return TOKEN_PROGRAM_ID;
  if (info.owner.equals(TOKEN_2022_PROGRAM_ID)) return TOKEN_2022_PROGRAM_ID;
  throw new Error('Mint is not owned by a token program.');
}

/** Lamports or token base units the payer can spend, for an honest "insufficient balance" message before signing. */
export async function spendable(connection: Connection, payer: PublicKey, mint: PublicKey | null, tokenProgram = TOKEN_PROGRAM_ID): Promise<bigint> {
  if (!mint) return BigInt(await connection.getBalance(payer, 'confirmed'));
  const ata = associatedTokenAddress(payer, mint, tokenProgram);
  try {
    const b = await connection.getTokenAccountBalance(ata, 'confirmed');
    return BigInt(b.value.amount);
  } catch {
    return 0n; // no token account yet
  }
}
