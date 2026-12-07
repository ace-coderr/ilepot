/**
 * The lazy Solana chunk. Everything that imports @solana/web3.js or the
 * Wallet Standard packages is reached only through `import('../solana')`, so
 * the landing page bundle does not carry it.
 */
import './polyfill';
import { Keypair, PublicKey } from '@solana/web3.js';
import { configureRpc, connectionFor } from './rpc';
import type { ClusterId } from '../lib/solana-core';

configureRpc({
  devnet: import.meta.env.VITE_SOLANA_RPC_DEVNET,
  mainnet: import.meta.env.VITE_SOLANA_RPC_MAINNET,
});

export { checkCluster, connectionFor, rpcEndpoint, verifiedHoldings, verifyPot, RpcUnreachable } from './rpc';
export { buildInstalmentTransaction, spendable, tokenProgramFor } from './tx';
export { connect, connectedAddress, disconnect, listWallets, onAccountChange, onWalletsChanged, signAndSend, WalletRejected } from './wallet';
export { jupiterQuote } from './jupiter';

/** A fresh random reference key for a pot. Only its public key is kept: nobody needs to sign with it. */
export function newReference(): string {
  return Keypair.generate().publicKey.toBase58();
}

export function toPublicKey(a: string): PublicKey {
  return new PublicKey(a);
}

/** Waits for a signature to reach `confirmed`; throws with the on-chain error if it failed. */
export async function confirm(
  cluster: ClusterId,
  signature: string,
  blockhash: string,
  lastValidBlockHeight: number,
): Promise<void> {
  const res = await connectionFor(cluster).confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
  if (res.value.err) throw new Error(`The transaction failed on-chain: ${JSON.stringify(res.value.err)}`);
}
